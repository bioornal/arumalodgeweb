import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/admin/auth";
import { getReservationById, transitionReservationStatus } from "@/lib/reservation/reservations.server";
import { confirmEvent, deleteEvent } from "@/lib/reservation/calendar.server";
import { sendConfirmationEmailOnce, sendReleaseEmail } from "@/lib/reservation/email/guest";
import type { UnitId } from "@/lib/reservation/reducer";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  // Defensa en profundidad (el middleware ya bloquea, pero re-verificamos).
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await ctx.params;
  let action: string;
  try {
    action = String(((await req.json()) as { action?: string }).action ?? "");
  } catch {
    return NextResponse.json({ error: "validation" }, { status: 400 });
  }
  if (action !== "confirm" && action !== "release") {
    return NextResponse.json({ error: "validation" }, { status: 400 });
  }

  const r = await getReservationById(id);
  if (!r) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (r.payment_method !== "transfer" || r.status !== "pending" || !r.calendar_event_id) {
    return NextResponse.json({ error: "invalid_state" }, { status: 400 });
  }

  try {
    // Orden deliberado: calendario primero, CAS de estado despues. Si el
    // calendario falla, el estado sigue en "pending" (no se persiste nada) y
    // el admin puede reintentar sin quedar en un estado a medio camino. El
    // CAS solo decide, entre dos clicks/pestanas que llegaron ambos a pasar
    // el guardia read-then-write de arriba, cual de los dos manda el email
    // (exactamente uno: el que gana el flip).
    if (action === "confirm") {
      await confirmEvent(r.unit_id as UnitId, r.calendar_event_id);
      const won = await transitionReservationStatus(id, "pending", "confirmed");
      if (won) await sendConfirmationEmailOnce(r.code);
    } else {
      await deleteEvent(r.unit_id as UnitId, r.calendar_event_id);
      const won = await transitionReservationStatus(id, "pending", "released");
      if (won) await sendReleaseEmail(r);
    }
  } catch (err) {
    console.error("[admin] acción fallo:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "server" }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
