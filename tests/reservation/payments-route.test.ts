import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const isRangeAvailable = vi.fn();
const createBookingEvent = vi.fn();
vi.mock("@/lib/reservation/calendar.server", () => ({
  isRangeAvailable: (...a: unknown[]) => isRangeAvailable(...a),
  createBookingEvent: (...a: unknown[]) => createBookingEvent(...a),
}));

const createCardPayment = vi.fn();
vi.mock("@/lib/reservation/payments.server", async () => {
  const actual = await vi.importActual<typeof import("@/lib/reservation/payments.server")>(
    "@/lib/reservation/payments.server",
  );
  return {
    ...actual,
    createCardPayment: (...a: unknown[]) => createCardPayment(...a),
  };
});

const insertReservation = vi.fn();
vi.mock("@/lib/reservation/reservations.server", () => ({
  insertReservation: (...a: unknown[]) => insertReservation(...a),
  upsertConfirmedByCode: vi.fn(),
  generateUniqueBookingCode: vi.fn(async () => "ARM-2026-TEST"),
}));

const sendConfirmationEmailOnce = vi.fn();
vi.mock("@/lib/reservation/email/guest", () => ({
  sendConfirmationEmailOnce: (...a: unknown[]) => sendConfirmationEmailOnce(...a),
}));

// Tarifas: siempre los defaults — el test no depende de la DB ni del admin.
vi.mock("@/lib/reservation/rate-settings.server", async () => {
  const { DEFAULT_RATE_SETTINGS } = await vi.importActual<
    typeof import("@/lib/reservation/rate-settings")
  >("@/lib/reservation/rate-settings");
  return { getRateSettings: () => Promise.resolve(DEFAULT_RATE_SETTINGS) };
});

vi.mock("@/lib/site-settings.server", () => ({
  getBookingMode: vi.fn(async () => "online" as const),
  isTestUnitEnabled: vi.fn(async () => false),
}));

const notifyAdminNewReservation = vi.fn();
const alertAdminPaymentWithoutSlot = vi.fn();
vi.mock("@/lib/reservation/email/admin", () => ({
  notifyAdminNewReservation: (...a: unknown[]) => notifyAdminNewReservation(...a),
  alertAdminPaymentWithoutSlot: (...a: unknown[]) => alertAdminPaymentWithoutSlot(...a),
}));

import { resetRateLimits } from "@/lib/rate-limit";
import { TEST_UNIT_TOTAL } from "@/lib/reservation/test-unit";
import { POST } from "@/app/api/payments/route";

const CARD = { token: "tok-1", paymentMethodId: "visa", installments: 1 };
const VALID = {
  unitId: "irupe",
  checkIn: "2026-07-02",
  checkOut: "2026-07-05",
  guests: 4,
  firstName: "Juan",
  lastName: "Pérez",
  email: "juan@test.com",
  phone: "+54",
  payment: CARD,
};

function post(body: unknown) {
  return new Request("http://t/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  resetRateLimits();
  isRangeAvailable.mockReset();
  createBookingEvent.mockReset();
  createCardPayment.mockReset();
  insertReservation.mockReset();
  insertReservation.mockResolvedValue(undefined);
  sendConfirmationEmailOnce.mockReset();
  notifyAdminNewReservation.mockReset();
  alertAdminPaymentWithoutSlot.mockReset();
  delete process.env.PAYMENTS_MOCK;
});
afterEach(() => { delete process.env.PAYMENTS_MOCK; });

describe("POST /api/payments", () => {
  it("approved → crea evento y responde 200 con código", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-1", status: "approved" });
    createBookingEvent.mockResolvedValue({ eventId: "evt-1" });
    const res = await POST(post(VALID));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("approved");
    expect(body.code).toMatch(/^ARM-\d{4}-[A-Z2-9]{4}$/);
    expect(createBookingEvent).toHaveBeenCalledOnce();
    expect(sendConfirmationEmailOnce).toHaveBeenCalledWith(expect.stringMatching(/^ARM-/));
  });

  it("cobra el total recalculado server-side, ignorando lo que mande el cliente", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-1", status: "approved" });
    createBookingEvent.mockResolvedValue({ eventId: "evt-1" });
    await POST(post({ ...VALID, amount: 1, total: 1 }));
    // Precio de lista = método TARJETA con la comisión ya incluida (method-pricing.ts):
    //   noche:    130.000 neto / (1 - 0,077) = 140.845,06 → redondeo ↑ a $100 = 140.900
    //   3 noches: 140.900 × 3                                              = 422.700
    //   limpieza: 30.000 tal cual — NO se grossea, para que el huésped vea
    //             siempre el mismo importe elija el método que elija.
    //   total:    422.700 + 30.000                                         = 452.700
    expect(createCardPayment.mock.calls[0][0].amount).toBe(452700);
  });

  it("rejected → NO crea evento, responde 200 rejected", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-2", status: "rejected", statusDetail: "cc_rejected" });
    const res = await POST(post(VALID));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("rejected");
    expect(createBookingEvent).not.toHaveBeenCalled();
  });

  it("pending → NO crea evento, responde 200 pending", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-3", status: "in_process" });
    const res = await POST(post(VALID));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("pending");
    expect(createBookingEvent).not.toHaveBeenCalled();
  });

  it("400 si el payload de reserva es inválido", async () => {
    const res = await POST(post({ ...VALID, email: "no-es-email" }));
    expect(res.status).toBe(400);
    expect(createCardPayment).not.toHaveBeenCalled();
  });

  it("400 si falta el método de pago", async () => {
    const { payment: _omit, ...noPay } = VALID;
    const res = await POST(post(noPay));
    expect(res.status).toBe(400);
  });

  it("409 si las fechas ya no están disponibles", async () => {
    isRangeAvailable.mockResolvedValue(false);
    const res = await POST(post(VALID));
    expect(res.status).toBe(409);
    expect(createCardPayment).not.toHaveBeenCalled();
  });

  it("502 fail-closed si el re-chequeo lanza", async () => {
    isRangeAvailable.mockRejectedValue(new Error("calendar down"));
    const res = await POST(post(VALID));
    expect(res.status).toBe(502);
  });

  it("502 si MP lanza", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockRejectedValue(new Error("mp down"));
    const res = await POST(post(VALID));
    expect(res.status).toBe(502);
  });

  it("502 si el insert del evento lanza tras approved", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-1", status: "approved" });
    createBookingEvent.mockRejectedValue(new Error("insert fail"));
    const res = await POST(post(VALID));
    expect(res.status).toBe(502);
  });

  it("502 tras approved + insert de evento fallido → avisa al dueño (plata cobrada sin reserva)", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-9", status: "approved" });
    createBookingEvent.mockRejectedValue(new Error("insert fail"));
    const res = await POST(post(VALID));
    expect(res.status).toBe(502);
    expect(alertAdminPaymentWithoutSlot).toHaveBeenCalledOnce();
    const arg = alertAdminPaymentWithoutSlot.mock.calls[0][0];
    expect(arg.paymentId).toBe("pay-9");
    expect(arg.code).toMatch(/^ARM-2026-TEST$/);
    expect(arg.email).toBe(VALID.email);
    expect(insertReservation).not.toHaveBeenCalled();
  });

  it("modo mock: mockOutcome approved crea evento sin llamar a MP", async () => {
    process.env.PAYMENTS_MOCK = "1";
    isRangeAvailable.mockResolvedValue(true);
    createBookingEvent.mockResolvedValue({ eventId: "evt-mock" });
    const res = await POST(post({ ...VALID, payment: { mockOutcome: "approved" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("approved");
    expect(createCardPayment).not.toHaveBeenCalled();
    expect(createBookingEvent).toHaveBeenCalledOnce();
  });

  it("mockOutcome se ignora si PAYMENTS_MOCK está apagado (400 sin token)", async () => {
    const res = await POST(post({ ...VALID, payment: { mockOutcome: "approved" } }));
    expect(res.status).toBe(400);
  });

  it("approved → inserta reserva card/confirmed en Supabase", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-1", status: "approved" });
    createBookingEvent.mockResolvedValue({ eventId: "evt-1" });
    await POST(post(VALID));
    expect(insertReservation).toHaveBeenCalledOnce();
    const row = insertReservation.mock.calls[0][0];
    expect(row.paymentMethod).toBe("card");
    expect(row.status).toBe("confirmed");
    expect(row.paymentId).toBe("pay-1");
    expect(row.calendarEventId).toBe("evt-1");
  });

  it("approved sigue 200 aunque el insert Supabase falle (best-effort)", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-1", status: "approved" });
    createBookingEvent.mockResolvedValue({ eventId: "evt-1" });
    insertReservation.mockRejectedValue(new Error("db down"));
    const res = await POST(post(VALID));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("approved");
  });

  it("pending → inserta reserva card/pending sin evento", async () => {
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-3", status: "in_process" });
    await POST(post(VALID));
    expect(insertReservation).toHaveBeenCalledOnce();
    expect(insertReservation.mock.calls[0][0].status).toBe("pending");
    expect(createBookingEvent).not.toHaveBeenCalled();
  });

  it("en modo whatsapp responde 503 y no cobra", async () => {
    const { getBookingMode } = await import("@/lib/site-settings.server");
    vi.mocked(getBookingMode).mockResolvedValueOnce("whatsapp");

    const res = await POST(post(VALID));

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "bookings_paused" });
    expect(createCardPayment).not.toHaveBeenCalled();
  });

  // Invariante que esta tarea entera existe para garantizar: el flag de la
  // unidad de prueba NUNCA abre una excepción para una unidad real. Si el
  // guard de la línea 84 de la ruta alguna vez se invierte (por ejemplo,
  // perdiendo la negación de isTestUnit), este test es el que tiene que
  // volverse rojo — ver la evidencia RED/GREEN en task-5-report.md.
  it("flag ON + modo whatsapp + unidad real → sigue en 503, no cobra", async () => {
    const { getBookingMode, isTestUnitEnabled } = await import("@/lib/site-settings.server");
    vi.mocked(getBookingMode).mockResolvedValueOnce("whatsapp");
    vi.mocked(isTestUnitEnabled).mockResolvedValueOnce(true);

    const res = await POST(post(VALID)); // VALID.unitId === "irupe" (unidad real)

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "bookings_paused" });
    expect(createCardPayment).not.toHaveBeenCalled();
  });

  it("flag OFF (default) + unitId 'prueba' → 400 validation", async () => {
    const res = await POST(post({ ...VALID, unitId: "prueba" }));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "validation" });
    expect(createCardPayment).not.toHaveBeenCalled();
  });

  it("flag ON + modo whatsapp + unitId 'prueba' → pasa el guard y cobra TEST_UNIT_TOTAL", async () => {
    const { getBookingMode, isTestUnitEnabled } = await import("@/lib/site-settings.server");
    vi.mocked(getBookingMode).mockResolvedValueOnce("whatsapp");
    vi.mocked(isTestUnitEnabled).mockResolvedValueOnce(true);
    isRangeAvailable.mockResolvedValue(true);
    createCardPayment.mockResolvedValue({ id: "pay-test", status: "approved" });
    createBookingEvent.mockResolvedValue({ eventId: "evt-test" });

    const res = await POST(post({ ...VALID, unitId: "prueba" }));

    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("approved");
    expect(createCardPayment.mock.calls[0][0].amount).toBe(TEST_UNIT_TOTAL);
  });
});
