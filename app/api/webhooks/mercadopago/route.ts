import { NextResponse } from "next/server";
import { getPayment, verifyWebhookSignature } from "@/lib/reservation/payments.server";
import {
  isRangeAvailable,
  createBookingEvent,
  findBookingEventByCode,
} from "@/lib/reservation/calendar.server";
import { upsertConfirmedByCode, type Locale } from "@/lib/reservation/reservations.server";
import { sendConfirmationEmailOnce } from "@/lib/reservation/email/guest";
import {
  notifyAdminNewReservation,
  alertAdminPaymentWithoutSlot,
} from "@/lib/reservation/email/admin";
import type { UnitId } from "@/lib/reservation/reducer";
import { TEST_UNIT_ID } from "@/lib/reservation/test-unit";

// Incluye la unidad de prueba SIN consultar el flag, a propósito: Mercado Pago
// puede entregar esta notificación minutos después del cobro, cuando el toggle
// ya se apagó. Consultarlo mataría el segundo camino de confirmación — que es
// justamente uno de los efectos que el test viene a verificar. No agrega
// superficie: acá solo llegan pagos que MP ya aprobó, con metadata emitida por
// nuestro propio servidor y firma verificada más arriba.
const VALID_UNITS: UnitId[] = ["yvyra", "amambay", "irupe", TEST_UNIT_ID];

export async function POST(req: Request) {
  let body: { type?: string; data?: { id?: string } };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const dataId = body.data?.id;
  if (!dataId) return NextResponse.json({ ok: true }); // nada que procesar

  const ok = verifyWebhookSignature({
    signatureHeader: req.headers.get("x-signature"),
    requestId: req.headers.get("x-request-id"),
    dataId: String(dataId),
    secret: process.env.MERCADOPAGO_WEBHOOK_SECRET ?? "",
  });
  if (!ok) return NextResponse.json({ error: "invalid_signature" }, { status: 401 });

  if (body.type !== "payment") return NextResponse.json({ ok: true });

  let payment;
  try {
    payment = await getPayment(String(dataId));
  } catch (err) {
    console.error("[webhook] getPayment fallo:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "fetch" }, { status: 502 });
  }

  if (payment.status !== "approved") return NextResponse.json({ ok: true });

  const m = (payment.metadata ?? {}) as Record<string, unknown>;
  const unitId = m.unit_id;
  const code = payment.externalReference;
  if (typeof unitId !== "string" || !(VALID_UNITS as string[]).includes(unitId) || !code) {
    return NextResponse.json({ ok: true }); // metadata incompleta; nada que hacer
  }

  try {
    const existing = await findBookingEventByCode(unitId as UnitId, code);

    // VENTANA CONOCIDA, no cerrada por este check (documentada a proposito,
    // ver hallazgo C del review de rama):
    //
    // /api/payments cobra la tarjeta y, de forma sincrona, crea el evento de
    // calendario y RECIEN DESPUES escribe la fila en `reservations`
    // (insertReservation, mas abajo en ese archivo). Si Mercado Pago entrega
    // este webhook entre el cobro y el createBookingEvent de /api/payments
    // (antes de que exista el evento), `existing` da null, tomamos la rama
    // "nueva" de abajo y creamos un SEGUNDO evento de calendario + un segundo
    // aviso al dueno para el mismo pago.
    //
    // Se investigo si consultar `reservations` por `code` ademas del evento
    // de calendario angostaria esta ventana: no lo hace. insertReservation
    // corre estrictamente DESPUES de createBookingEvent en /api/payments, o
    // sea que cualquier caso en el que ya exista la fila es un caso en el
    // que el evento de calendario ya existia tambien, y `existing` ya lo
    // hubiera detectado arriba. Consultar una senal que llega mas tarde no
    // puede cubrir una ventana que la senal mas temprana ya no cubre.
    //
    // El cierre real requiere unicidad a nivel de base de datos que arbitre
    // la CREACION (no solo la deteccion posterior): por ejemplo, escribir la
    // fila de `reservations` (o un lock) ANTES de tocar el calendario en
    // ambos call sites, apoyado en el UNIQUE de `reservations.code`. Eso es
    // una migracion de Supabase y queda fuera de alcance aca.
    const upsertInput = {
      code,
      unitId: unitId as UnitId,
      unitName: String(m.unit_name),
      checkIn: String(m.check_in),
      checkOut: String(m.check_out),
      nights: Number(m.nights),
      guests: Number(m.guests),
      firstName: String(m.first_name),
      lastName: String(m.last_name),
      email: String(m.email),
      phone: String(m.phone ?? ""),
      total: Number(m.total),
      paymentId: String(payment.id),
      locale: (m.locale === "en" || m.locale === "pt" ? m.locale : "es") as Locale,
    };

    if (existing) {
      // idempotente: no recrea el evento, pero igual refleja el estado en Supabase
      try {
        await upsertConfirmedByCode({ ...upsertInput, calendarEventId: existing.eventId });
      } catch (err) {
        console.error("[webhook] persist supabase (idempotente) fallo:", err instanceof Error ? err.message : err);
      }
      await sendConfirmationEmailOnce(code);
      return NextResponse.json({ ok: true });
    }

    const available = await isRangeAvailable(unitId as UnitId, {
      from: String(m.check_in),
      to: String(m.check_out),
    });
    if (!available) {
      console.error(`[webhook] pago ${payment.id} aprobado pero fechas ocupadas (code ${code})`);
      await alertAdminPaymentWithoutSlot({
        code,
        paymentId: String(payment.id),
        unitName: String(m.unit_name),
        checkIn: String(m.check_in),
        checkOut: String(m.check_out),
        firstName: String(m.first_name),
        lastName: String(m.last_name),
        email: String(m.email),
        phone: String(m.phone ?? ""),
        total: Number(m.total),
      });
      return NextResponse.json({ ok: true }); // requiere intervención manual / reembolso
    }

    const ev = await createBookingEvent(unitId as UnitId, {
      unitName: String(m.unit_name),
      firstName: String(m.first_name),
      lastName: String(m.last_name),
      email: String(m.email),
      phone: String(m.phone ?? ""),
      guests: Number(m.guests),
      checkIn: String(m.check_in),
      checkOut: String(m.check_out),
      nights: Number(m.nights),
      total: Number(m.total),
      code,
      paymentId: payment.id,
    });

    try {
      await upsertConfirmedByCode({ ...upsertInput, calendarEventId: ev.eventId });
    } catch (err) {
      console.error("[webhook] persist supabase fallo:", err instanceof Error ? err.message : err);
    }
    await sendConfirmationEmailOnce(code);
    await notifyAdminNewReservation({
      code,
      unitName: String(m.unit_name),
      firstName: String(m.first_name),
      lastName: String(m.last_name),
      email: String(m.email),
      phone: String(m.phone ?? ""),
      checkIn: String(m.check_in),
      checkOut: String(m.check_out),
      nights: Number(m.nights),
      guests: Number(m.guests),
      total: Number(m.total),
      paymentMethod: "card",
    });
  } catch (err) {
    console.error("[webhook] confirmación fallo:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "confirm" }, { status: 502 });
  }

  return NextResponse.json({ ok: true });
}
