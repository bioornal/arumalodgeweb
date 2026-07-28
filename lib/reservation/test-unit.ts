import { getUnit, type Unit, type UnitSlug } from "@/lib/units";
import type { RateSettings } from "./rate-settings";
import { methodTotal, transferSavings, type PaymentMethod } from "./method-pricing";

// Unidad de alojamiento que NO existe, para probar la cadena completa de una
// reserva pagada (cobro → calendario → Supabase → emails) sin cobrarle una
// estadía real a nadie. Se habilita con el toggle de /admin/configuracion.
//
// Este módulo es el dueño único del ID y del monto. Igual que el TEST_AMOUNT de
// app/api/admin/test-payment/route.ts, el monto vive ACÁ y en ningún otro lado:
// nunca viaja desde el cliente, el server siempre lo recalcula con checkoutTotal.

export const TEST_UNIT_ID = "prueba";

/** El catálogo público (UnitSlug) más la unidad de prueba. */
export type BookableUnitId = UnitSlug | typeof TEST_UNIT_ID;

/** Como Unit, pero el slug puede ser el de la unidad de prueba. */
export type BookableUnit = Omit<Unit, "slug"> & { slug: BookableUnitId };

/** Total final de la estadía de prueba, plano: no depende de las noches. */
export const TEST_UNIT_TOTAL = 2500; // ARS

// guests: 6 y no más, porque parseGuests (search.ts) rechaza > 6 y la unidad
// quedaría inalcanzable desde la URL.
export const TEST_UNIT: BookableUnit = {
  slug: TEST_UNIT_ID,
  name: "UNIDAD DE PRUEBA — no es una reserva real",
  price: TEST_UNIT_TOTAL,
  specs: { guests: 6, bedrooms: 1, baths: 1, area: 1 },
};

export function isTestUnit(id: string): id is typeof TEST_UNIT_ID {
  return id === TEST_UNIT_ID;
}

/**
 * ¿Este request puede saltear el corte de modo WhatsApp?
 * Solo si pide explícitamente la unidad de prueba Y el toggle está encendido.
 * El flag global NO alcanza: sin mirar la unidad pedida, prender el toggle
 * abriría el checkout de las unidades reales a cualquiera con un deep-link.
 */
export function allowsTestUnit(requestedUnit: unknown, flagEnabled: boolean): boolean {
  return flagEnabled && typeof requestedUnit === "string" && isTestUnit(requestedUnit);
}

/** La ficha de la unidad, sea del catálogo o la de prueba. */
export function resolveUnit(id: BookableUnitId): BookableUnit {
  return isTestUnit(id) ? TEST_UNIT : getUnit(id)!;
}

/**
 * ÚNICO lugar que decide cuánto sale una reserva. Lo usan el checkout (para
 * mostrar el monto y para inicializar el Brick) y /api/payments (para cobrarlo).
 * Que el monto mostrado y el cobrado salgan de la misma línea no es cosmético:
 * si divergieran, el Brick tokenizaría un importe distinto del que se captura.
 */
export function checkoutTotal(
  s: RateSettings,
  method: PaymentMethod,
  unitId: BookableUnitId,
  nights: number,
): number {
  return isTestUnit(unitId) ? TEST_UNIT_TOTAL : methodTotal(s, method, unitId, nights);
}

/** Ahorro por transferencia. La unidad de prueba no lo ofrece: es solo tarjeta. */
export function checkoutSavings(
  s: RateSettings,
  unitId: BookableUnitId,
  nights: number,
): number {
  return isTestUnit(unitId) ? 0 : transferSavings(s, unitId, nights);
}
