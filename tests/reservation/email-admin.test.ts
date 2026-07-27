import { describe, it, expect, vi, beforeEach } from "vitest";

const sendEmail = vi.fn();
vi.mock("@/lib/reservation/email/client", () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
}));

import { notifyAdminNewReservation, alertAdminPaymentWithoutSlot } from "@/lib/reservation/email/admin";

const BASE = {
  code: "ARM-2026-AB12", unitName: "Casa Tatú",
  firstName: "Juan", lastName: "Pérez", email: "juan@test.com", phone: "+5493757111222",
  checkIn: "2026-07-02", checkOut: "2026-07-05", nights: 3, guests: 4, total: 480000,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ARUMA_ADMIN_EMAIL", "dueno@test.com");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://aruma.test");
  sendEmail.mockResolvedValue(true);
});

describe("notifyAdminNewReservation", () => {
  it("transferencia → el asunto pide revisar el comprobante", async () => {
    await notifyAdminNewReservation({ ...BASE, paymentMethod: "transfer" });
    const arg = sendEmail.mock.calls[0][0];
    expect(arg.to).toBe("dueno@test.com");
    expect(arg.subject).toContain("Revisar comprobante");
    expect(arg.subject).toContain("ARM-2026-AB12");
  });

  it("tarjeta → el asunto dice confirmada, sin pedir acción", async () => {
    await notifyAdminNewReservation({ ...BASE, paymentMethod: "card" });
    const arg = sendEmail.mock.calls[0][0];
    expect(arg.subject).toContain("confirmada");
    expect(arg.subject).not.toContain("Revisar");
  });

  it("incluye el contacto del huésped y el link al panel", async () => {
    await notifyAdminNewReservation({ ...BASE, paymentMethod: "transfer" });
    const { html } = sendEmail.mock.calls[0][0];
    expect(html).toContain("juan@test.com");
    expect(html).toContain("+5493757111222");
    expect(html).toContain("https://aruma.test/admin/reservas");
  });

  it("sin ARUMA_ADMIN_EMAIL → no envía, no lanza", async () => {
    vi.stubEnv("ARUMA_ADMIN_EMAIL", "");
    await expect(
      notifyAdminNewReservation({ ...BASE, paymentMethod: "card" }),
    ).resolves.toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("alertAdminPaymentWithoutSlot", () => {
  const ALERT = {
    code: "ARM-2026-AB12", paymentId: "1234567890", unitName: "Casa Tatú",
    checkIn: "2026-07-02", checkOut: "2026-07-05",
    firstName: "Juan", lastName: "Pérez", email: "juan@test.com",
    phone: "+5493757111222", total: 480000,
  };

  it("marca el asunto como urgente y nombra el pago", async () => {
    await alertAdminPaymentWithoutSlot(ALERT);
    const arg = sendEmail.mock.calls[0][0];
    expect(arg.subject).toContain("[URGENTE]");
    expect(arg.subject).toContain("ARM-2026-AB12");
  });

  it("trae todo lo necesario para actuar sin abrir otra herramienta", async () => {
    await alertAdminPaymentWithoutSlot(ALERT);
    const { html } = sendEmail.mock.calls[0][0];
    for (const needle of ["1234567890", "juan@test.com", "+5493757111222", "Casa Tatú"]) {
      expect(html).toContain(needle);
    }
  });

  it("nombra las dos salidas posibles", async () => {
    await alertAdminPaymentWithoutSlot(ALERT);
    const { html } = sendEmail.mock.calls[0][0];
    expect(html.toLowerCase()).toContain("reembols");
    expect(html.toLowerCase()).toContain("reubic");
  });

  it("sin ARUMA_ADMIN_EMAIL → no envía, no lanza", async () => {
    vi.stubEnv("ARUMA_ADMIN_EMAIL", "");
    await expect(alertAdminPaymentWithoutSlot(ALERT)).resolves.toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
