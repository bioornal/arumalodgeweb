import { UNITS, CLEANING_FEE, BASE_GUESTS, type UnitSlug } from "@/lib/units";

// Tarifas editables desde /admin/tarifas. Viven en Supabase (tabla rate_settings);
// este módulo es la forma compartida (server + cliente + tests, sin imports de server).
//
// IMPORTANTE: el precio sigue siendo TARIFA PLANA por unidad. `baseGuests` y
// `extraGuestFee` se guardan para un futuro recargo por huésped, pero hoy NO
// entran en el cálculo del total (ver pricing.ts).
export type RateSettings = {
  nightly: Record<UnitSlug, number>;
  cleaningFee: number;
  baseGuests: number;
  extraGuestFee: number;
  /** Comisión % del cobro con tarjeta (MP). Los precios públicos la incluyen (ver method-pricing.ts). */
  cardFeePct: number;
  /** Costo % del cobro por transferencia (retención IIBB). */
  transferFeePct: number;
};

// Fallback si la DB no responde o aún no se corrió el SQL: los mismos valores
// que siempre estuvieron hardcodeados en lib/units.ts → el sitio nunca rompe.
export const DEFAULT_RATE_SETTINGS: RateSettings = {
  nightly: {
    yvyra: UNITS.find((u) => u.slug === "yvyra")!.price,
    amambay: UNITS.find((u) => u.slug === "amambay")!.price,
    irupe: UNITS.find((u) => u.slug === "irupe")!.price,
  },
  cleaningFee: CLEANING_FEE,
  baseGuests: BASE_GUESTS,
  extraGuestFee: 0,
  cardFeePct: 7.7,
  transferFeePct: 5,
};

// ---- Fila de Supabase ↔ RateSettings -------------------------------------

export type RateSettingsRow = {
  nightly_yvyra: number;
  nightly_amambay: number;
  nightly_irupe: number;
  cleaning_fee: number;
  base_guests: number;
  extra_guest_fee: number;
  // Pueden faltar si aún no se corrió el ALTER de setup.sql en Supabase.
  card_fee_pct?: number | string | null;
  transfer_fee_pct?: number | string | null;
};

/** numeric de Postgres puede llegar como string; ausente/int inválido → default. */
function parsePct(v: number | string | null | undefined, fallback: number): number {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 30 ? n : fallback;
}

export function rowToSettings(row: any): RateSettings {
  return {
    nightly: {
      yvyra: row.nightly_yvyra ?? 200000,
      amambay: row.nightly_amambay ?? row.nightly_mberu ?? 200000,
      irupe: row.nightly_irupe ?? row.nightly_tatu ?? 130000,
    },
    cleaningFee: row.cleaning_fee,
    baseGuests: row.base_guests,
    extraGuestFee: row.extra_guest_fee,
    cardFeePct: parsePct(row.card_fee_pct, DEFAULT_RATE_SETTINGS.cardFeePct),
    transferFeePct: parsePct(row.transfer_fee_pct, DEFAULT_RATE_SETTINGS.transferFeePct),
  };
}

export function settingsToRow(s: RateSettings): RateSettingsRow {
  return {
    nightly_yvyra: s.nightly.yvyra,
    nightly_amambay: s.nightly.amambay,
    nightly_irupe: s.nightly.irupe,
    cleaning_fee: s.cleaningFee,
    base_guests: s.baseGuests,
    extra_guest_fee: s.extraGuestFee,
    card_fee_pct: s.cardFeePct,
    transfer_fee_pct: s.transferFeePct,
  };
}

// ---- Validación de la entrada del formulario admin -------------------------

const MAX_ARS = 100_000_000; // techo anti-tipeo (100 palos)

function parseMoney(raw: string): number | null {
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 0 || n > MAX_ARS) return null;
  return n;
}

export type RateSettingsInput = Record<keyof RateSettingsRow, string>;

/** % con hasta 2 decimales entre 0 y 30 (acepta coma o punto). */
function parsePctInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null; // Number("") === 0: el vacío NO es 0%
  const n = Number(trimmed.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 30) return null;
  return Math.round(n * 100) / 100;
}

/** Valida los campos del form de /admin/tarifas. Devuelve error legible o el valor listo para guardar. */
export function parseRateSettingsInput(
  raw: RateSettingsInput,
): { ok: true; value: RateSettings } | { ok: false; error: string } {
  const nightly: Record<UnitSlug, number> = { yvyra: 0, amambay: 0, irupe: 0 };
  for (const slug of ["yvyra", "amambay", "irupe"] as const) {
    const n = parseMoney(raw[`nightly_${slug}`]);
    if (n === null || n === 0) return { ok: false, error: "El precio por noche debe ser un entero mayor a 0." };
    nightly[slug] = n;
  }
  const cleaningFee = parseMoney(raw.cleaning_fee);
  if (cleaningFee === null) return { ok: false, error: "La tasa de limpieza debe ser un entero mayor o igual a 0." };
  const extraGuestFee = parseMoney(raw.extra_guest_fee);
  if (extraGuestFee === null) return { ok: false, error: "El cargo por huésped extra debe ser un entero mayor o igual a 0." };
  const baseGuests = Number(raw.base_guests.trim());
  if (!Number.isInteger(baseGuests) || baseGuests < 1 || baseGuests > 20) {
    return { ok: false, error: "Los huéspedes incluidos deben ser un entero entre 1 y 20." };
  }
  const cardFeePct = parsePctInput(raw.card_fee_pct);
  if (cardFeePct === null) return { ok: false, error: "La comisión de tarjeta debe ser un % entre 0 y 30." };
  const transferFeePct = parsePctInput(raw.transfer_fee_pct);
  if (transferFeePct === null) return { ok: false, error: "El costo de transferencia debe ser un % entre 0 y 30." };
  return { ok: true, value: { nightly, cleaningFee, baseGuests, extraGuestFee, cardFeePct, transferFeePct } };
}
