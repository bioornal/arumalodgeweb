import { parseIcsBusyDates } from "./ics";
import type { Availability, DateRange } from "./availability";
import type { UnitId } from "./reducer";

// Solo debe importarse desde código server (route handler). No agregar
// "server-only" para mantener el módulo testeable en Vitest.

const ENV_BY_UNIT: Record<UnitId, string> = {
  yvyra: "ARUMA_ICS_YVYRA",
  amambay: "ARUMA_ICS_MBERU",
  irupe: "ARUMA_ICS_TATU",
  // ARUMA_ICS_PRUEBA NO se configura a propósito: no entra en el presupuesto de
  // 4KB de env vars de Netlify (4016/4096 ocupados). Sin ella getAvailabilityServer
  // devuelve el stub fail-open — "todo disponible" —, que contra un calendario de
  // test vacío da el mismo resultado que el feed real. El camino del dinero (el
  // re-chequeo antes de cobrar) usa la Calendar API, no el ICS, así que no se
  // degrada ninguna garantía.
  prueba: "ARUMA_ICS_PRUEBA",
};

export function resolveIcsUrl(unitId: UnitId): string | undefined {
  const primaryKey = `ARUMA_ICS_${unitId.toUpperCase()}`;
  const legacyKey = ENV_BY_UNIT[unitId];
  return process.env[primaryKey] || (legacyKey ? process.env[legacyKey] : undefined);
}

export async function getAvailabilityServer(
  unitId: UnitId,
  range: DateRange,
): Promise<Availability> {
  const url = resolveIcsUrl(unitId);
  if (!url) {
    console.error(`[availability] falta env ARUMA_ICS_${unitId.toUpperCase()} para unidad ${unitId}`);
    return { disabledDates: [], source: "stub" };
  }
  try {
    const res = await fetch(url, { next: { revalidate: 60 } });
    if (!res.ok) {
      console.error(`[availability] ICS fetch ${res.status} para ${unitId}`);
      return { disabledDates: [], source: "stub" };
    }
    const ics = await res.text();
    return { disabledDates: parseIcsBusyDates(ics, range), source: "google-calendar" };
  } catch (err) {
    // No logueamos `url` ni el objeto crudo: la URL .ics es una credencial secreta.
    console.error(
      `[availability] error ICS para ${unitId}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { disabledDates: [], source: "stub" };
  }
}
