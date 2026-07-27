import { describe, it, expect, vi, beforeEach } from "vitest";

const getReservationById = vi.fn();
const transitionReservationStatus = vi.fn();
vi.mock("@/lib/reservation/reservations.server", () => ({
  getReservationById: (...a: unknown[]) => getReservationById(...a),
  transitionReservationStatus: (...a: unknown[]) => transitionReservationStatus(...a),
}));

const confirmEvent = vi.fn();
const deleteEvent = vi.fn();
vi.mock("@/lib/reservation/calendar.server", () => ({
  confirmEvent: (...a: unknown[]) => confirmEvent(...a),
  deleteEvent: (...a: unknown[]) => deleteEvent(...a),
}));

const getAdminUser = vi.fn();
vi.mock("@/lib/admin/auth", () => ({
  getAdminUser: (...a: unknown[]) => getAdminUser(...a),
}));

const sendConfirmationEmailOnce = vi.fn();
const sendReleaseEmail = vi.fn();
vi.mock("@/lib/reservation/email/guest", () => ({
  sendConfirmationEmailOnce: (...a: unknown[]) => sendConfirmationEmailOnce(...a),
  sendReleaseEmail: (...a: unknown[]) => sendReleaseEmail(...a),
}));

import { POST } from "@/app/api/admin/reservations/[id]/route";

function post(action: string) {
  return new Request("http://t/api/admin/reservations/abc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
}
const ctx = { params: Promise.resolve({ id: "abc" }) };

beforeEach(() => {
  vi.clearAllMocks();
  getAdminUser.mockResolvedValue({ email: "admin@aruma.com" });
  transitionReservationStatus.mockResolvedValue(true);
  getReservationById.mockResolvedValue({
    id: "abc", unit_id: "tatu", calendar_event_id: "evt-1",
    payment_method: "transfer", status: "pending", code: "ARM-2026-AB12",
    unit_name: "Casa Tatú", first_name: "Juan", email: "juan@test.com",
    check_in: "2026-07-02", check_out: "2026-07-05", locale: "es",
  });
});

describe("POST /api/admin/reservations/[id]", () => {
  it("confirm → confirmEvent + transicion pending→confirmed", async () => {
    const res = await POST(post("confirm"), ctx);
    expect(res.status).toBe(200);
    expect(confirmEvent).toHaveBeenCalledWith("tatu", "evt-1");
    expect(transitionReservationStatus).toHaveBeenCalledWith("abc", "pending", "confirmed");
    expect(sendConfirmationEmailOnce).toHaveBeenCalledWith("ARM-2026-AB12");
  });

  it("release → deleteEvent + transicion pending→released + aviso al huésped", async () => {
    const res = await POST(post("release"), ctx);
    expect(res.status).toBe(200);
    expect(deleteEvent).toHaveBeenCalledWith("tatu", "evt-1");
    expect(transitionReservationStatus).toHaveBeenCalledWith("abc", "pending", "released");
    expect(sendReleaseEmail).toHaveBeenCalledOnce();
    expect(sendReleaseEmail.mock.calls[0][0].code).toBe("ARM-2026-AB12");
  });

  it("confirm no dispara el aviso de liberación", async () => {
    await POST(post("confirm"), ctx);
    expect(sendReleaseEmail).not.toHaveBeenCalled();
  });

  it("release: transición perdida (otro click ya la hizo) → NO manda el email de liberación, sigue ok:true", async () => {
    transitionReservationStatus.mockResolvedValue(false);
    const res = await POST(post("release"), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(deleteEvent).toHaveBeenCalledWith("tatu", "evt-1");
    expect(sendReleaseEmail).not.toHaveBeenCalled();
  });

  it("confirm: transición perdida (otro click ya la hizo) → NO manda la confirmación de nuevo", async () => {
    transitionReservationStatus.mockResolvedValue(false);
    const res = await POST(post("confirm"), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(confirmEvent).toHaveBeenCalledWith("tatu", "evt-1");
    expect(sendConfirmationEmailOnce).not.toHaveBeenCalled();
  });

  it("401 si no hay admin", async () => {
    getAdminUser.mockResolvedValue(null);
    const res = await POST(post("confirm"), ctx);
    expect(res.status).toBe(401);
  });

  it("400 si la reserva no es transfer/pending", async () => {
    getReservationById.mockResolvedValue({ id: "abc", payment_method: "card", status: "confirmed" });
    const res = await POST(post("confirm"), ctx);
    expect(res.status).toBe(400);
    expect(confirmEvent).not.toHaveBeenCalled();
  });

  it("404 si la reserva no existe", async () => {
    getReservationById.mockResolvedValue(null);
    const res = await POST(post("confirm"), ctx);
    expect(res.status).toBe(404);
  });
});
