# Unidad de prueba E2E — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agregar una unidad de alojamiento oculta, habilitable con un toggle en `/admin/configuracion`, que cobra $2500 fijos con tarjeta y recorre el flujo real completo (calendario, `reservations`, email al huésped con PDF, aviso al dueño) para poder verificarlo end-to-end sin cobrarle una estadía real a nadie.

**Architecture:** Se separa el *catálogo público* (`UnitSlug`, 3 unidades con precio en `rate_settings`) del *conjunto reservable* (`BookableUnitId = UnitSlug | "prueba"`). El pipeline de reserva pasa al tipo ancho; los módulos de pricing siguen con `UnitSlug` y no se tocan. Un módulo nuevo, `lib/reservation/test-unit.ts`, es dueño único del ID, el monto, la ficha y la función `checkoutTotal` que usan tanto el cliente como el servidor.

**Tech Stack:** Next.js 16 (App Router, RSC + server actions), TypeScript, Supabase (`site_settings`), Google Calendar API, Mercado Pago SDK React (Payment Brick), Resend, Vitest.

**Spec:** `docs/superpowers/specs/2026-07-27-unidad-prueba-e2e-design.md`

## Global Constraints

- El monto de la unidad de prueba es **2500 ARS**, total final de la estadía, plano, sin importar la cantidad de noches. Definido una sola vez en `TEST_UNIT_TOTAL`.
- El ID de la unidad de prueba es la string **`"prueba"`**, definida una sola vez en `TEST_UNIT_ID`.
- El flag `testUnitEnabled` se lee **siempre server-side**. Ningún componente cliente decide si se puede cobrar.
- Default cerrado en todos lados: ante error de Supabase, columna ausente o valor no booleano, el flag vale `false`.
- La unidad de prueba **no** entra en `UNITS`, `getRatesForRange`, sitemap, JSON-LD, ni en el catálogo público. `UnitSlug` no cambia.
- El camino de transferencia (`/api/reservations/transfer`) queda excluido. El test es solo con tarjeta.
- Los módulos de pricing (`pricing.ts`, `method-pricing.ts`, `rate-settings.ts`, `rates.server.ts`) **no se modifican** en ninguna tarea.
- `ARUMA_ICS_PRUEBA` **no se configura** (no entra en el presupuesto de 4KB de env vars de Netlify, que está en 4016/4096). El fail-open de `getAvailabilityServer` la hace innecesaria.
- Tests con `pnpm test`. Cada tarea termina con `pnpm test` en verde y `npx tsc --noEmit` sin errores.
- El repo `aruma-web` commitea directo en `main` y tiene deploy continuo.

---

### Task 1: Módulo `test-unit.ts`

Crea el módulo dueño del modo prueba. Adición pura: no modifica ningún tipo existente, así que el build queda verde sin tocar nada más.

**Files:**
- Create: `lib/reservation/test-unit.ts`
- Test: `tests/reservation/test-unit.test.ts`

**Interfaces:**
- Consumes: `Unit`, `UnitSlug`, `getUnit` de `@/lib/units`; `RateSettings` de `./rate-settings`; `methodTotal`, `transferSavings`, `PaymentMethod` de `./method-pricing`.
- Produces:
  - `TEST_UNIT_ID: "prueba"`
  - `TEST_UNIT_TOTAL: 2500`
  - `type BookableUnitId = UnitSlug | "prueba"`
  - `type BookableUnit = Omit<Unit, "slug"> & { slug: BookableUnitId }`
  - `TEST_UNIT: BookableUnit`
  - `isTestUnit(id: string): id is "prueba"`
  - `resolveUnit(id: BookableUnitId): BookableUnit`
  - `checkoutTotal(s: RateSettings, method: PaymentMethod, unitId: BookableUnitId, nights: number): number`
  - `checkoutSavings(s: RateSettings, unitId: BookableUnitId, nights: number): number`

- [ ] **Step 1: Write the failing test**

Create `tests/reservation/test-unit.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import {
  TEST_UNIT_ID,
  TEST_UNIT_TOTAL,
  TEST_UNIT,
  isTestUnit,
  resolveUnit,
  checkoutTotal,
  checkoutSavings,
} from "@/lib/reservation/test-unit";
import { methodTotal } from "@/lib/reservation/method-pricing";
import type { RateSettings } from "@/lib/reservation/rate-settings";

const SETTINGS: RateSettings = {
  nightly: { yvyra: 200000, amambay: 150000, irupe: 130000 },
  cleaningFee: 30000,
  baseGuests: 4,
  extraGuestFee: 0,
  cardFeePct: 7.7,
  transferFeePct: 5,
};

describe("isTestUnit", () => {
  it("solo reconoce la string exacta", () => {
    expect(isTestUnit(TEST_UNIT_ID)).toBe(true);
    expect(isTestUnit("prueba")).toBe(true);
    expect(isTestUnit("yvyra")).toBe(false);
    expect(isTestUnit("Prueba")).toBe(false);
    expect(isTestUnit("")).toBe(false);
  });
});

describe("TEST_UNIT", () => {
  it("no supera el máximo de huéspedes que acepta la URL (parseGuests: 6)", () => {
    expect(TEST_UNIT.specs.guests).toBeLessThanOrEqual(6);
  });

  it("el nombre avisa que no es una reserva real (va en los emails)", () => {
    expect(TEST_UNIT.name.toLowerCase()).toContain("prueba");
  });
});

describe("resolveUnit", () => {
  it("devuelve la ficha de prueba para la unidad de prueba", () => {
    expect(resolveUnit(TEST_UNIT_ID)).toBe(TEST_UNIT);
  });

  it("devuelve la unidad real del catálogo para el resto", () => {
    expect(resolveUnit("irupe").name).toBe("Cabaña Irupé");
  });
});

describe("checkoutTotal", () => {
  it("la unidad de prueba cuesta 2500 sin importar las noches", () => {
    for (const nights of [1, 3, 7]) {
      expect(checkoutTotal(SETTINGS, "card", TEST_UNIT_ID, nights)).toBe(TEST_UNIT_TOTAL);
    }
  });

  it("la unidad de prueba cuesta 2500 en cualquier método", () => {
    expect(checkoutTotal(SETTINGS, "card", TEST_UNIT_ID, 2)).toBe(2500);
    expect(checkoutTotal(SETTINGS, "transfer", TEST_UNIT_ID, 2)).toBe(2500);
  });

  it("para una unidad real delega en methodTotal sin alterar el resultado", () => {
    expect(checkoutTotal(SETTINGS, "card", "irupe", 3)).toBe(
      methodTotal(SETTINGS, "card", "irupe", 3),
    );
    expect(checkoutTotal(SETTINGS, "transfer", "yvyra", 5)).toBe(
      methodTotal(SETTINGS, "transfer", "yvyra", 5),
    );
  });
});

describe("checkoutSavings", () => {
  it("la unidad de prueba no ofrece ahorro por transferencia", () => {
    expect(checkoutSavings(SETTINGS, TEST_UNIT_ID, 3)).toBe(0);
  });

  it("para una unidad real delega en transferSavings", () => {
    expect(checkoutSavings(SETTINGS, "irupe", 3)).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/reservation/test-unit.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/reservation/test-unit"`.

- [ ] **Step 3: Write the implementation**

Create `lib/reservation/test-unit.ts`:

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test tests/reservation/test-unit.test.ts`
Expected: PASS — 9 tests.

- [ ] **Step 5: Verify nothing else broke**

Run: `pnpm test && npx tsc --noEmit`
Expected: toda la suite en verde, tsc sin salida.

- [ ] **Step 6: Commit**

```bash
git add lib/reservation/test-unit.ts tests/reservation/test-unit.test.ts
git commit -m "feat(test-unit): modulo de la unidad de prueba a \$2500"
```

---

### Task 2: Migrar los call sites de precio a `checkoutTotal`

Reemplaza `methodTotal`/`transferSavings`/`getUnit` por los wrappers, **todavía con `UnitId` de 3 miembros**. Es un refactor de comportamiento idéntico: los tests existentes son la red que lo prueba.

Esto se hace ANTES de ampliar el tipo para que la ampliación (Task 3) no rompa el build.

**Files:**
- Modify: `components/reservas/OrderSummary.tsx:4,11,24,27,31`
- Modify: `components/reservas/StepPago.tsx:11,36`
- Modify: `components/reservas/StepTransferencia.tsx:10,28,29`
- Modify: `components/reservas/Confirmacion.tsx:8,23,25`
- Modify: `app/api/payments/route.ts:11,79,94`

**Interfaces:**
- Consumes: `checkoutTotal`, `checkoutSavings`, `resolveUnit` de Task 1.
- Produces: nada nuevo. Los cinco archivos dejan de importar `methodTotal`/`transferSavings`/`getUnit` directamente.

- [ ] **Step 1: Run the existing suite to establish the baseline**

Run: `pnpm test`
Expected: PASS. Anotá el número de tests: es el mismo que tiene que dar al final.

- [ ] **Step 2: Migrate `OrderSummary.tsx`**

Reemplazá el import de la línea 4:

```ts
import { resolveUnit, checkoutSavings } from "@/lib/reservation/test-unit";
```

(borrá `import { getUnit } from "@/lib/units";`)

Reemplazá la línea 11:

```ts
import { methodRates, type PaymentMethod } from "@/lib/reservation/method-pricing";
```

Reemplazá las líneas 24, 27 y 31:

```ts
  const unit = resolveUnit(state.unitId);
  const nights = computeNights(state.checkIn, state.checkOut);
  const rates = methodRates(settings, method);
  const nightly = rates.nightly[state.unitId];
  const cleaningFee = rates.cleaningFee;
  const subtotal = computeSubtotal(nightly, nights);
  const total = computeTotal(nightly, nights, cleaningFee);
  const savings = checkoutSavings(settings, state.unitId, nights);
```

(El desglose por noche de la unidad de prueba se resuelve en Task 6; acá solo se cambia la fuente de `unit` y `savings`.)

- [ ] **Step 3: Migrate `StepPago.tsx`**

Reemplazá la línea 11:

```ts
import { type PaymentMethod } from "@/lib/reservation/method-pricing";
import { checkoutTotal } from "@/lib/reservation/test-unit";
```

Reemplazá la línea 36:

```ts
  const total = checkoutTotal(settings, "card", state.unitId, nights);
```

- [ ] **Step 4: Migrate `StepTransferencia.tsx`**

Reemplazá la línea 10:

```ts
import { checkoutTotal, checkoutSavings } from "@/lib/reservation/test-unit";
```

Reemplazá las líneas 28-29:

```ts
  const total = checkoutTotal(settings, "transfer", state.unitId, nights);
  const savings = checkoutSavings(settings, state.unitId, nights);
```

- [ ] **Step 5: Migrate `Confirmacion.tsx`**

Reemplazá la línea 8:

```ts
import { type PaymentMethod } from "@/lib/reservation/method-pricing";
import { resolveUnit, checkoutTotal } from "@/lib/reservation/test-unit";
```

(borrá el import de `getUnit` de `@/lib/units`)

Reemplazá las líneas 23 y 25:

```ts
  const unit = resolveUnit(state.unitId);
  const nights = computeNights(state.checkIn, state.checkOut);
  const total = checkoutTotal(settings, method, state.unitId, nights);
```

- [ ] **Step 6: Migrate `app/api/payments/route.ts`**

Reemplazá la línea 11:

```ts
import { checkoutTotal, resolveUnit } from "@/lib/reservation/test-unit";
```

(borrá `import { methodTotal } from "@/lib/reservation/method-pricing";` y `import { getUnit } from "@/lib/units";`)

Reemplazá la línea 79:

```ts
  const unit = resolveUnit(unitId);
```

Reemplazá la línea 94:

```ts
  // Precio de lista = método tarjeta (comisión MP incluida; ver method-pricing.ts).
  // La unidad de prueba cortocircuita a su monto fijo (ver test-unit.ts).
  const total = checkoutTotal(settings, "card", unit.slug, nights);
```

- [ ] **Step 7: Verify the refactor changed no behavior**

Run: `pnpm test && npx tsc --noEmit`
Expected: mismo número de tests en verde que en el Step 1, tsc sin salida. `tests/reservation/payments-route.test.ts` es la red principal acá — si pasa, los montos no cambiaron.

- [ ] **Step 8: Commit**

```bash
git add components/reservas/OrderSummary.tsx components/reservas/StepPago.tsx components/reservas/StepTransferencia.tsx components/reservas/Confirmacion.tsx app/api/payments/route.ts
git commit -m "refactor(reservas): centralizar el total del checkout en checkoutTotal"
```

---

### Task 3: Ampliar `UnitId` a `BookableUnitId`

Amplía el tipo del pipeline de reserva y completa los `Record<UnitId, string>` que TypeScript señale. Nadie puede reservar la unidad de prueba todavía — las validaciones de runtime siguen aceptando solo 3 unidades.

**Files:**
- Modify: `lib/reservation/reducer.ts:5`
- Modify: `lib/reservation/calendar.server.ts:6-10`
- Modify: `lib/reservation/availability.server.ts:8-12`
- Test: `tests/reservation/calendar.server.test.ts` (agregar caso)

**Interfaces:**
- Consumes: `BookableUnitId` de Task 1.
- Produces: `UnitId` (en `reducer.ts`) pasa a ser alias de `BookableUnitId`. Todos los consumidores de `UnitId` — `search.ts`, las rutas de API, `reservations.server.ts`, `calendar.server.ts`, `availability.server.ts` — heredan el tipo ancho sin cambiar sus imports.

- [ ] **Step 1: Write the failing test**

Agregá a `tests/reservation/calendar.server.test.ts`, dentro del `describe` que ya existe para `resolveCalendarId` (si no hay uno, creá `describe("resolveCalendarId", ...)` al final del archivo):

```ts
  it("resuelve el calendario de la unidad de prueba desde ARUMA_CAL_PRUEBA", async () => {
    process.env.ARUMA_CAL_PRUEBA = "prueba@group.calendar.google.com";
    const { resolveCalendarId } = await import("@/lib/reservation/calendar.server");
    expect(resolveCalendarId("prueba")).toBe("prueba@group.calendar.google.com");
    delete process.env.ARUMA_CAL_PRUEBA;
  });
```

Si `resolveCalendarId` no está exportado en `lib/reservation/calendar.server.ts:34`, exportalo (`export function resolveCalendarId`).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/reservation/calendar.server.test.ts`
Expected: FAIL — TypeScript rechaza `"prueba"` como argumento de tipo `UnitId`.

- [ ] **Step 3: Widen the type in `reducer.ts`**

Reemplazá la línea 5 de `lib/reservation/reducer.ts`:

```ts
import type { BookableUnitId } from "./test-unit";

// El conjunto reservable = catálogo público + unidad de prueba. El alias se
// mantiene porque `UnitId` es el nombre que importan ~10 módulos; ampliar acá
// hace que TypeScript marque cada Record<UnitId, …> que quedó incompleto.
export type UnitId = BookableUnitId;
```

(el `import type { CheckoutQuery } from "./search";` de la línea 3 se mantiene)

- [ ] **Step 4: Run tsc to find every incomplete Record**

Run: `npx tsc --noEmit`
Expected: FAIL con dos errores de tipo `Property 'prueba' is missing`, en `lib/reservation/calendar.server.ts:6` y `lib/reservation/availability.server.ts:8`.

- [ ] **Step 5: Complete `CAL_ENV_BY_UNIT`**

Reemplazá las líneas 6-10 de `lib/reservation/calendar.server.ts`:

```ts
const CAL_ENV_BY_UNIT: Record<UnitId, string> = {
  yvyra: "ARUMA_CAL_YVYRA",
  amambay: "ARUMA_CAL_MBERU",
  irupe: "ARUMA_CAL_TATU",
  // Sin nombre legacy: resolveCalendarId ya deriva ARUMA_CAL_PRUEBA del slug.
  // La entrada existe para satisfacer el Record y documentar la env var.
  prueba: "ARUMA_CAL_PRUEBA",
};
```

- [ ] **Step 6: Complete `ENV_BY_UNIT`**

Reemplazá las líneas 8-12 de `lib/reservation/availability.server.ts`:

```ts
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
```

- [ ] **Step 7: Add the regression tests that keep the test unit out of pricing**

Ampliar `UnitId` es el momento en que la unidad de prueba podría filtrarse al
catálogo público sin que nada avise. Estos dos tests son la red permanente.

Agregá a `tests/reservation/method-pricing.test.ts`:

```ts
describe("aislamiento del catálogo público", () => {
  it("methodRates devuelve exactamente las 3 unidades reales", () => {
    const rates = methodRates(SETTINGS, "card");
    expect(Object.keys(rates.nightly).sort()).toEqual(["amambay", "irupe", "yvyra"]);
  });
});
```

Agregá a `tests/reservation/rates.server.test.ts`, dentro del `describe` que ya
existe para `getRatesForRange`:

```ts
  it("no lista la unidad de prueba: el catálogo público son 3 unidades", async () => {
    const rates = await getRatesForRange("2027-01-10", "2027-01-12", 2);
    expect(rates.map((r) => r.unit.slug).sort()).toEqual(["amambay", "irupe", "yvyra"]);
  });
```

- [ ] **Step 8: Run tests and tsc**

Run: `pnpm test && npx tsc --noEmit`
Expected: toda la suite en verde (incluidos los tests nuevos de los Steps 1 y 7), tsc sin salida.

- [ ] **Step 9: Commit**

```bash
git add lib/reservation/reducer.ts lib/reservation/calendar.server.ts lib/reservation/availability.server.ts tests/reservation/calendar.server.test.ts tests/reservation/method-pricing.test.ts tests/reservation/rates.server.test.ts
git commit -m "feat(units): ampliar UnitId a BookableUnitId (catalogo + prueba)"
```

---

### Task 4: Flag `testUnitEnabled` en `site_settings`

Agrega el flag a la tabla, al módulo compartido y al módulo server. Todavía no lo lee nadie.

**Files:**
- Modify: `supabase/setup.sql:98-103`
- Modify: `lib/site-settings.ts`
- Modify: `lib/site-settings.server.ts`
- Test: `tests/site-settings.test.ts`

**Interfaces:**
- Consumes: nada de tareas anteriores.
- Produces:
  - `SiteSettings` gana el campo `testUnitEnabled: boolean`
  - `SiteSettingsRow` gana `test_unit_enabled?: boolean | null`
  - `DEFAULT_SITE_SETTINGS.testUnitEnabled === false`
  - `saveTestUnitEnabled(enabled: boolean): Promise<void>` en `site-settings.server.ts`
  - `isTestUnitEnabled(): Promise<boolean>` en `site-settings.server.ts`

- [ ] **Step 1: Write the failing test**

Agregá al final de `tests/site-settings.test.ts`:

```ts
describe("testUnitEnabled", () => {
  it("default cerrado", () => {
    expect(DEFAULT_SITE_SETTINGS.testUnitEnabled).toBe(false);
  });

  it("columna ausente (no se corrió el ALTER) → false", () => {
    expect(rowToSiteSettings({ booking_mode: "online" }).testUnitEnabled).toBe(false);
  });

  it("null → false", () => {
    expect(
      rowToSiteSettings({ booking_mode: "online", test_unit_enabled: null }).testUnitEnabled,
    ).toBe(false);
  });

  it("valor no booleano → false", () => {
    expect(
      rowToSiteSettings({
        booking_mode: "online",
        test_unit_enabled: "si" as unknown as boolean,
      }).testUnitEnabled,
    ).toBe(false);
  });

  it("true solo con el booleano true", () => {
    expect(
      rowToSiteSettings({ booking_mode: "online", test_unit_enabled: true }).testUnitEnabled,
    ).toBe(true);
  });

  it("siteSettingsToRow NO emite test_unit_enabled", () => {
    // Si lo emitiera, guardar el modo de reserva desde el panel apagaría el
    // toggle de la unidad de prueba de rebote: saveBookingMode construye un
    // SiteSettings solo con booking_mode y el resto quedaría en su default.
    const row = siteSettingsToRow({ bookingMode: "online", testUnitEnabled: true });
    expect("test_unit_enabled" in row).toBe(false);
  });
});
```

Agregá `DEFAULT_SITE_SETTINGS` y `siteSettingsToRow` al import del archivo si no están.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/site-settings.test.ts`
Expected: FAIL — `testUnitEnabled` no existe en el tipo ni en el objeto.

- [ ] **Step 3: Add the column to `supabase/setup.sql`**

Reemplazá el bloque de las líneas 98-106:

```sql
create table if not exists public.site_settings (
  id           smallint primary key default 1 check (id = 1),
  booking_mode text not null default 'whatsapp'
               check (booking_mode in ('whatsapp', 'online')),
  updated_at   timestamptz not null default now()
);

-- Unidad de prueba (ver docs/superpowers/specs/2026-07-27-unidad-prueba-e2e-design.md).
-- ALTER separado del create para que corra también sobre bases ya existentes.
alter table public.site_settings
  add column if not exists test_unit_enabled boolean not null default false;

-- Fila inicial en el modo CERRADO: abrir el cobro es siempre una acción explícita.
insert into public.site_settings (id) values (1) on conflict (id) do nothing;
```

- [ ] **Step 4: Update `lib/site-settings.ts`**

Reemplazá el tipo `SiteSettings`, el default, `SiteSettingsRow` y `rowToSiteSettings`:

```ts
export type SiteSettings = {
  /** "whatsapp": reserva online pausada, los CTAs derivan a WhatsApp. */
  bookingMode: BookingMode;
  /** Unidad de alojamiento de prueba habilitada (ver lib/reservation/test-unit.ts). */
  testUnitEnabled: boolean;
};

// El default es el modo CERRADO. Si la DB no responde, si la tabla no existe,
// si la columna trae basura: el sitio no cobra. Nunca al revés.
export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  bookingMode: "whatsapp",
  testUnitEnabled: false,
};

export type SiteSettingsRow = {
  // Pueden faltar si aún no se corrió el SQL de setup.
  booking_mode?: string | null;
  test_unit_enabled?: boolean | null;
};

export function rowToSiteSettings(row: SiteSettingsRow): SiteSettings {
  return {
    bookingMode: isBookingMode(row.booking_mode)
      ? row.booking_mode
      : DEFAULT_SITE_SETTINGS.bookingMode,
    // Estrictamente `=== true`: un string, un null o un 1 no habilitan cobros.
    testUnitEnabled: row.test_unit_enabled === true,
  };
}
```

`siteSettingsToRow` **no se toca**: sigue emitiendo solo `booking_mode`. Agregale este comentario encima:

```ts
// Solo emite booking_mode a propósito. Es lo que persiste saveSiteSettings, y
// el upsert de Supabase toca únicamente las columnas provistas — así guardar el
// modo de reserva no puede apagar la unidad de prueba de rebote. El toggle de
// prueba se persiste con saveTestUnitEnabled, que hace su propio update dirigido.
```

`parseSiteSettingsInput` **no se toca**: sigue validando solo `booking_mode`. Pero su retorno ahora tiene que construir un `SiteSettings` completo — cambiá la última línea:

```ts
  return { ok: true, value: { bookingMode: mode, testUnitEnabled: false } };
}
```

y agregá encima:

```ts
  // testUnitEnabled es irrelevante acá: siteSettingsToRow no lo emite, así que
  // este valor nunca llega a la base. Se completa solo para tipar el SiteSettings.
```

- [ ] **Step 5: Update `lib/site-settings.server.ts`**

Agregá al final del archivo:

```ts
/**
 * Persiste SOLO la columna del toggle de prueba, con un update dirigido.
 *
 * No reusa saveSiteSettings a propósito: ese hace upsert de un SiteSettings
 * completo, y armarlo exigiría leer el estado actual con getSiteSettings() —
 * que ante un error de Supabase devuelve el default CERRADO. Un blip de red en
 * medio de ese merge escribiría booking_mode='whatsapp' pisando un 'online'
 * legítimo y pausaría las reservas sin que nadie lo pidiera.
 */
export async function saveTestUnitEnabled(enabled: boolean): Promise<void> {
  const { error } = await getServiceClient()
    .from("site_settings")
    .update({ test_unit_enabled: enabled })
    .eq("id", 1);
  if (error) throw new Error(`saveTestUnitEnabled: ${error.message}`);
  invalidateSiteSettingsCache();
}

/**
 * Punto de entrada único para preguntar si la unidad de prueba está habilitada.
 * Igual que getBookingMode: no llamar a getSiteSettings() directo para decidir
 * si se puede cobrar.
 */
export async function isTestUnitEnabled(): Promise<boolean> {
  return (await getSiteSettings()).testUnitEnabled;
}
```

- [ ] **Step 6: Run tests and tsc**

Run: `pnpm test && npx tsc --noEmit`
Expected: verde. Si `tests/site-settings-server.test.ts` o `tests/admin/actions.test.ts` construyen un `SiteSettings` a mano, tsc va a pedir el campo nuevo: agregales `testUnitEnabled: false`.

- [ ] **Step 7: Run the SQL against Supabase**

Copiá el `alter table` del Step 3 al SQL Editor del proyecto de Supabase y ejecutalo. Es idempotente (`if not exists`).

Verificá:

```sql
select booking_mode, test_unit_enabled from public.site_settings where id = 1;
```

Expected: una fila, `test_unit_enabled = false`.

- [ ] **Step 8: Commit**

```bash
git add supabase/setup.sql lib/site-settings.ts lib/site-settings.server.ts tests/site-settings.test.ts
git commit -m "feat(site-settings): flag test_unit_enabled con default cerrado"
```

---

### Task 5: Compuertas del servidor

Abre las rutas de API a la unidad de prueba, siempre detrás del flag. Al terminar esta tarea la unidad ya se puede cobrar por API, aunque el checkout todavía no la deje llegar.

**Files:**
- Modify: `lib/reservation/search.ts:4,27-33`
- Modify: `app/api/payments/route.ts:22-27,50-56`
- Modify: `app/api/availability/[unitId]/route.ts:5-9,20-27`
- Modify: `app/api/webhooks/mercadopago/route.ts:17`
- Test: `tests/reservation/search.test.ts`

**Interfaces:**
- Consumes: `TEST_UNIT_ID`, `isTestUnit` de Task 1; `isTestUnitEnabled()` de Task 4.
- Produces: `parseCheckoutQuery(sp: Raw, opts?: { allowTestUnit?: boolean }): CheckoutQuery | null` — el segundo parámetro es opcional y su default es `false`.

- [ ] **Step 1: Write the failing test**

Agregá a `tests/reservation/search.test.ts`, dentro del `describe("parseCheckoutQuery", ...)`:

```ts
  const BASE = { checkIn: "2027-01-10", checkOut: "2027-01-12", guests: "2" };

  it("rechaza la unidad de prueba por default (sin opts)", () => {
    expect(parseCheckoutQuery({ ...BASE, unit: "prueba" })).toBeNull();
  });

  it("rechaza la unidad de prueba con allowTestUnit explícitamente en false", () => {
    expect(parseCheckoutQuery({ ...BASE, unit: "prueba" }, { allowTestUnit: false })).toBeNull();
  });

  it("acepta la unidad de prueba con allowTestUnit en true", () => {
    expect(parseCheckoutQuery({ ...BASE, unit: "prueba" }, { allowTestUnit: true })).toEqual({
      checkIn: "2027-01-10",
      checkOut: "2027-01-12",
      guests: 2,
      unitId: "prueba",
    });
  });

  it("allowTestUnit no habilita unidades inventadas", () => {
    expect(parseCheckoutQuery({ ...BASE, unit: "cualquiera" }, { allowTestUnit: true })).toBeNull();
  });

  it("las unidades reales siguen andando con y sin la opción", () => {
    expect(parseCheckoutQuery({ ...BASE, unit: "irupe" })?.unitId).toBe("irupe");
    expect(parseCheckoutQuery({ ...BASE, unit: "irupe" }, { allowTestUnit: true })?.unitId).toBe("irupe");
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/reservation/search.test.ts`
Expected: FAIL — `parseCheckoutQuery` acepta un solo argumento y devuelve `null` para `"prueba"` en todos los casos.

- [ ] **Step 3: Update `lib/reservation/search.ts`**

Reemplazá la línea 4 y la función `parseCheckoutQuery`:

```ts
import { TEST_UNIT_ID } from "./test-unit";

const VALID_UNITS: UnitId[] = ["yvyra", "amambay", "irupe"];

// … (parseRateQuery sin cambios) …

export type CheckoutOptions = {
  /**
   * Habilita la unidad de prueba. El default es false a propósito: quien no
   * opte explícitamente sigue rechazándola. El único que puede optar es el
   * server, que lo decide leyendo el flag de site_settings.
   */
  allowTestUnit?: boolean;
};

export function parseCheckoutQuery(sp: Raw, opts: CheckoutOptions = {}): CheckoutQuery | null {
  const base = parseRateQuery(sp);
  if (!base) return null;
  if (!sp.unit) return null;
  const allowed = opts.allowTestUnit ? [...VALID_UNITS, TEST_UNIT_ID] : VALID_UNITS;
  if (!(allowed as string[]).includes(sp.unit)) return null;
  return { ...base, unitId: sp.unit as UnitId };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test tests/reservation/search.test.ts`
Expected: PASS.

- [ ] **Step 5: Gate `/api/payments`**

En `app/api/payments/route.ts`, reemplazá las líneas 22-27:

```ts
const VALID_UNITS: UnitId[] = ["yvyra", "amambay", "irupe"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isUnitId(v: unknown, allowTestUnit: boolean): v is UnitId {
  if (typeof v !== "string") return false;
  if (isTestUnit(v)) return allowTestUnit;
  return (VALID_UNITS as string[]).includes(v);
}
```

Agregá el import:

```ts
import { checkoutTotal, resolveUnit, isTestUnit } from "@/lib/reservation/test-unit";
import { getBookingMode, isTestUnitEnabled } from "@/lib/site-settings.server";
```

Reemplazá el bloque de las líneas 50-56 (el corte por modo WhatsApp) para que corra DESPUÉS de parsear el body — necesita saber qué unidad es. Movelo justo debajo de la validación de campos, y dejá en su lugar solo la lectura del flag:

```ts
  // Se lee antes que nada: decide si "prueba" es siquiera una unidad válida.
  const testUnitOn = await isTestUnitEnabled();

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "validation" }, { status: 400 });
  }

  const { unitId, checkIn, checkOut, guests, firstName, lastName, email, phone, payment, locale: localeRaw } = body;
  const locale = localeRaw === "en" || localeRaw === "pt" ? localeRaw : "es";

  if (
    !isUnitId(unitId, testUnitOn) ||
    typeof checkIn !== "string" || !DATE_RE.test(checkIn) ||
    typeof checkOut !== "string" || !DATE_RE.test(checkOut) ||
    checkOut <= checkIn ||
    typeof guests !== "number" || !Number.isInteger(guests) || guests < 1 ||
    typeof firstName !== "string" || !firstName.trim() ||
    typeof lastName !== "string" || !lastName.trim() ||
    typeof email !== "string" || !isValidEmail(email)
  ) {
    return NextResponse.json({ error: "validation" }, { status: 400 });
  }

  // Reservas online pausadas (modo WhatsApp): no se cobra.
  //
  // La unidad de prueba es la única excepción, y por eso existe: permite correr
  // el test end-to-end con el sitio CERRADO al público, sin abrir una ventana en
  // la que un huésped real pueda pagar una estadía real. isUnitId ya garantizó
  // que "prueba" solo llega hasta acá con el flag encendido.
  if (!isTestUnit(unitId) && isWhatsAppBookingMode(await getBookingMode())) {
    return NextResponse.json({ error: "bookings_paused" }, { status: 503 });
  }
```

Borrá el bloque original de las líneas 50-56 y las declaraciones duplicadas de `body`/`unitId`/validación que quedaron arriba.

- [ ] **Step 6: Gate `/api/availability/[unitId]`**

En `app/api/availability/[unitId]/route.ts`, reemplazá las líneas 5-9:

```ts
import { isTestUnit } from "@/lib/reservation/test-unit";
import { isTestUnitEnabled } from "@/lib/site-settings.server";

const VALID_UNITS: UnitId[] = ["yvyra", "amambay", "irupe"];

function isUnitId(v: string, allowTestUnit: boolean): v is UnitId {
  if (isTestUnit(v)) return allowTestUnit;
  return (VALID_UNITS as string[]).includes(v);
}
```

Reemplazá las líneas 24-27 (dentro del `GET`):

```ts
  const { unitId } = await ctx.params;
  if (!isUnitId(unitId, await isTestUnitEnabled())) {
    return NextResponse.json(STUB, { status: 400 });
  }
```

- [ ] **Step 7: Open the webhook, without the flag**

En `app/api/webhooks/mercadopago/route.ts`, reemplazá la línea 17:

```ts
import { TEST_UNIT_ID } from "@/lib/reservation/test-unit";

// Incluye la unidad de prueba SIN consultar el flag, a propósito: Mercado Pago
// puede entregar esta notificación minutos después del cobro, cuando el toggle
// ya se apagó. Consultarlo mataría el segundo camino de confirmación — que es
// justamente uno de los efectos que el test viene a verificar. No agrega
// superficie: acá solo llegan pagos que MP ya aprobó, con metadata emitida por
// nuestro propio servidor y firma verificada más arriba.
const VALID_UNITS: UnitId[] = ["yvyra", "amambay", "irupe", TEST_UNIT_ID];
```

- [ ] **Step 8: Run tests and tsc**

Run: `pnpm test && npx tsc --noEmit`
Expected: verde. `tests/reservation/payments-route.test.ts` y `tests/reservation/webhook-route.test.ts` mockean `site-settings.server`: si fallan por `isTestUnitEnabled` sin mockear, agregá `isTestUnitEnabled: vi.fn(async () => false)` al mock existente de ese módulo.

- [ ] **Step 9: Commit**

```bash
git add lib/reservation/search.ts app/api/payments/route.ts "app/api/availability/[unitId]/route.ts" app/api/webhooks/mercadopago/route.ts tests/reservation/search.test.ts
git commit -m "feat(api): compuertas de la unidad de prueba detras del flag"
```

---

### Task 6: Checkout accesible por URL directa

Deja que el deep-link llegue al flujo y que el resumen y el paso de pago muestren el monto plano. Al terminar esta tarea el test ya se puede correr a mano.

**Files:**
- Modify: `app/[locale]/reservas/page.tsx:6-8,40-52`
- Modify: `components/reservas/ReservaFlow.tsx:18,27-30`
- Modify: `components/reservas/OrderSummary.tsx:96-112`
- Modify: `components/reservas/StepPago.tsx:103-106`

**Interfaces:**
- Consumes: `parseCheckoutQuery(sp, opts)` de Task 5; `isTestUnitEnabled()` de Task 4; `isTestUnit`, `TEST_UNIT_TOTAL` de Task 1.
- Produces: `ReservaFlow` gana la prop requerida `allowTestUnit: boolean`.

- [ ] **Step 1: Let the page render for the test unit**

En `app/[locale]/reservas/page.tsx`, reemplazá el import de la línea 7:

```ts
import { getBookingMode, isTestUnitEnabled } from "@/lib/site-settings.server";
```

Reemplazá el cuerpo del componente (líneas 40-52):

```ts
  const { locale } = await params;
  setRequestLocale(locale);

  const allowTestUnit = await isTestUnitEnabled();

  // Reservas online pausadas: el checkout deriva a tarifas (reserva vía WhatsApp).
  //
  // Salvo que la unidad de prueba esté habilitada: en ese caso la página tiene
  // que renderizar igual, porque es el único camino para correr el test con el
  // sitio cerrado al público. Quien no traiga ?unit=prueba en la URL igual se
  // topa con el guard de ReservaFlow, que lo manda a /tarifas.
  if (!allowTestUnit && isWhatsAppBookingMode(await getBookingMode())) {
    redirect(`/${locale}/tarifas`);
  }

  const settings = await getRateSettings();

  return (
    <main>
      <Suspense fallback={null}>
        <ReservaFlow settings={settings} allowTestUnit={allowTestUnit} />
      </Suspense>
    </main>
  );
```

- [ ] **Step 2: Thread the flag through `ReservaFlow`**

En `components/reservas/ReservaFlow.tsx`, reemplazá la línea 18:

```ts
export function ReservaFlow({
  settings,
  allowTestUnit,
}: {
  settings: RateSettings;
  allowTestUnit: boolean;
}) {
```

Reemplazá el `useMemo` de las líneas 27-30:

```ts
  const query = useMemo(
    () => parseCheckoutQuery({ unit, checkIn, checkOut, guests }, { allowTestUnit }),
    [unit, checkIn, checkOut, guests, allowTestUnit],
  );
```

- [ ] **Step 3: Flat breakdown in `OrderSummary`** — ⚠️ ADELANTADO A LA TASK 3 (2026-07-27)

**No hagas este paso.** Al ampliar `UnitId` en la Task 3, `tsc` falla en
`OrderSummary.tsx:27` (`rates.nightly[state.unitId]` indexa un
`Record<UnitSlug, number>` con el tipo ya ancho). Dejar el arreglo acá dejaría
`tsc` roto entre la Task 3 y la Task 6, y cada tarea tiene que cerrar en verde.
El cambio completo se hizo en la Task 3. Pasá directo al Step 4.

<details><summary>Contenido original (ya aplicado en la Task 3)</summary>

En `components/reservas/OrderSummary.tsx`, agregá al import de `test-unit`:

```ts
import { resolveUnit, checkoutSavings, checkoutTotal, isTestUnit } from "@/lib/reservation/test-unit";
```

Reemplazá el cálculo del total (la línea `const total = computeTotal(...)`):

```ts
  const total = checkoutTotal(settings, method, state.unitId, nights);
```

`computeTotal` queda sin usar — sacalo del import de `@/lib/reservation/pricing`
de las líneas 6-10, o eslint va a marcar la variable no usada:

```ts
import { computeNights, computeSubtotal } from "@/lib/reservation/pricing";
```

Reemplazá el bloque "Price breakdown" (líneas 96-112) por:

```tsx
      {/* Price breakdown */}
      {isTestUnit(state.unitId) ? (
        // Precio plano: no depende de las noches, no hay limpieza que prorratear.
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
          <span style={{ color: "#9fb0a3" }}>Estadía de prueba</span>
          <span style={{ color: "#F8F5F0" }}>{money(total)}</span>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
            <span style={{ color: "#9fb0a3" }}>
              {money(nightly)} × {nights || 0}
            </span>
            <span style={{ color: "#F8F5F0" }}>
              {nights > 0 ? money(subtotal) : "—"}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
            <span style={{ color: "#9fb0a3" }}>{t("cleaning")}</span>
            <span style={{ color: "#F8F5F0" }}>
              {nights > 0 ? money(cleaningFee) : "—"}
            </span>
          </div>
        </div>
      )}
```

</details>

- [ ] **Step 4: Force card in `StepPago`**

En `components/reservas/StepPago.tsx`, agregá `isTestUnit` al import de `test-unit`:

```ts
import { checkoutTotal, isTestUnit } from "@/lib/reservation/test-unit";
```

Reemplazá las líneas 103-106:

```tsx
  return (
    <div>
      {/* La unidad de prueba está excluida de /api/reservations/transfer: ofrecer
          la pestaña llevaría a un rechazo del servidor recién al final del paso. */}
      {!isTestUnit(state.unitId) && (
        <MethodTabs method={method} setMethod={onMethodChange} t={t} />
      )}
      {method === "transfer" && !isTestUnit(state.unitId) ? (
```

- [ ] **Step 5: Run tests and tsc**

Run: `pnpm test && npx tsc --noEmit`
Expected: verde. Si algún test renderiza `ReservaFlow`, tsc va a pedir la prop nueva: pasale `allowTestUnit={false}`.

- [ ] **Step 6: Verify in the browser**

Levantá el dev server y, con el flag todavía en `false` en la base, entrá a:

`http://localhost:3000/es/reservas?unit=prueba&checkIn=2027-07-27&checkOut=2027-07-28&guests=2`

Expected: redirige a `/es/tarifas`. El flag apagado cierra el camino.

Después poné el flag en `true` a mano:

```sql
update public.site_settings set test_unit_enabled = true where id = 1;
```

Esperá 30 segundos (TTL del memo de `site-settings.server.ts`) o reiniciá el dev server, y recargá la misma URL.

Expected: renderiza el checkout, el resumen dice "UNIDAD DE PRUEBA — no es una reserva real", el desglose muestra una sola línea "Estadía de prueba $2.500", el total es $2.500, y el paso Pago no ofrece la pestaña de transferencia.

Volvé a dejarlo en `false`:

```sql
update public.site_settings set test_unit_enabled = false where id = 1;
```

- [ ] **Step 7: Commit**

```bash
git add "app/[locale]/reservas/page.tsx" components/reservas/ReservaFlow.tsx components/reservas/OrderSummary.tsx components/reservas/StepPago.tsx
git commit -m "feat(checkout): unidad de prueba accesible por deep-link"
```

---

### Task 7: Toggle en el panel de administración

Reemplaza el `update` manual por SQL con un botón, y le da al operador el link listo para copiar.

**Files:**
- Create: `app/admin/configuracion/TestUnitToggle.tsx`
- Modify: `app/admin/configuracion/actions.ts`
- Modify: `app/admin/configuracion/page.tsx:1-4,11-13,31-33`
- Test: `tests/admin/actions.test.ts`

**Interfaces:**
- Consumes: `saveTestUnitEnabled` de Task 4; `TEST_UNIT_ID`, `TEST_UNIT_TOTAL` de Task 1.
- Produces: `saveTestUnit(prev, formData): Promise<SaveModeState>` en `actions.ts`; componente `<TestUnitToggle current={boolean} />`.

- [ ] **Step 1: Write the failing test**

Agregá a `tests/admin/actions.test.ts`:

```ts
describe("saveTestUnit", () => {
  it("prende el flag cuando el form manda '1'", async () => {
    const fd = new FormData();
    fd.set("test_unit_enabled", "1");
    const res = await saveTestUnit(undefined, fd);
    expect(res).toEqual({ ok: true });
    expect(saveTestUnitEnabled).toHaveBeenCalledWith(true);
  });

  it("apaga el flag con cualquier otro valor", async () => {
    const fd = new FormData();
    fd.set("test_unit_enabled", "0");
    await saveTestUnit(undefined, fd);
    expect(saveTestUnitEnabled).toHaveBeenCalledWith(false);
  });

  it("campo ausente → apaga (nunca prende por accidente)", async () => {
    const fd = new FormData();
    await saveTestUnit(undefined, fd);
    expect(saveTestUnitEnabled).toHaveBeenCalledWith(false);
  });

  it("si Supabase falla devuelve error, no ok", async () => {
    vi.mocked(saveTestUnitEnabled).mockRejectedValueOnce(new Error("boom"));
    const fd = new FormData();
    fd.set("test_unit_enabled", "1");
    const res = await saveTestUnit(undefined, fd);
    expect(res?.ok).toBeUndefined();
    expect(res?.error).toBeTruthy();
  });
});
```

Agregá `saveTestUnit` al import de `@/app/admin/configuracion/actions` y `saveTestUnitEnabled` al mock de `@/lib/site-settings.server` que ya existe en ese archivo.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/admin/actions.test.ts`
Expected: FAIL — `saveTestUnit is not a function`.

- [ ] **Step 3: Add the server action**

Agregá al final de `app/admin/configuracion/actions.ts`:

```ts
export async function saveTestUnit(
  _prev: SaveModeState,
  formData: FormData,
): Promise<SaveModeState> {
  // Se prende solo con el "1" exacto. Cualquier otra cosa —campo ausente, string
  // vacía, basura— apaga: la dirección segura del error es no dejar cobrable una
  // unidad que nadie pidió habilitar.
  const enabled = formData.get("test_unit_enabled") === "1";

  try {
    await saveTestUnitEnabled(enabled);
  } catch {
    return {
      error:
        "No se pudo guardar en Supabase. ¿Corriste el ALTER de test_unit_enabled del setup.sql en el SQL Editor?",
    };
  }

  // /reservas decide server-side si deja pasar el deep-link de la unidad de
  // prueba; sin revalidar seguiría sirviendo la decisión anterior.
  for (const locale of routing.locales) {
    revalidatePath(`/${locale}/reservas`);
  }

  return { ok: true };
}
```

Agregá `saveTestUnitEnabled` al import de `@/lib/site-settings.server` de la línea 7.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test tests/admin/actions.test.ts`
Expected: PASS.

- [ ] **Step 5: Build the toggle component**

Create `app/admin/configuracion/TestUnitToggle.tsx`:

```tsx
"use client";

import { useActionState } from "react";
import { saveTestUnit } from "./actions";
import { TEST_UNIT_ID, TEST_UNIT_TOTAL } from "@/lib/reservation/test-unit";

/** Fechas del link de prueba: bien lejos, para no colisionar con nada real. */
function testLink(): string {
  const day = 24 * 60 * 60 * 1000;
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const checkIn = new Date(Date.now() + 365 * day);
  const checkOut = new Date(Date.now() + 366 * day);
  return `/es/reservas?unit=${TEST_UNIT_ID}&checkIn=${fmt(checkIn)}&checkOut=${fmt(checkOut)}&guests=2`;
}

export function TestUnitToggle({ current }: { current: boolean }) {
  const [state, action, pending] = useActionState(saveTestUnit, undefined);
  const link = testLink();

  return (
    <div style={card}>
      <h2 style={h2}>Unidad de prueba</h2>

      <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "18px 0" }}>
        <span
          style={{
            display: "inline-block",
            width: 10,
            height: 10,
            borderRadius: "50%",
            background: current ? "#b0741d" : "#8a8170",
          }}
        />
        <strong style={{ fontSize: 17 }}>
          {current ? "HABILITADA" : "Deshabilitada"}
        </strong>
      </div>

      <p style={hint}>
        Una unidad de alojamiento que no existe, para probar la cadena completa de
        una reserva pagada: cobro con tarjeta, evento en el calendario de prueba,
        fila en reservas, email al huésped y aviso al dueño. No aparece en el
        sitio, no está en el buscador ni en tarifas, y no bloquea disponibilidad
        de ninguna unidad real. Solo se llega por el link de acá abajo.
      </p>

      {current && (
        <div style={{ margin: "0 0 18px" }}>
          <p style={{ ...hint, margin: "0 0 6px" }}>Link del test (abrilo en incógnito):</p>
          <code
            style={{
              display: "block",
              padding: "10px 12px",
              background: "#F8F5F0",
              border: "1px solid #E7E0D4",
              borderRadius: 4,
              fontSize: 12,
              wordBreak: "break-all",
            }}
          >
            {link}
          </code>
          <p role="alert" style={{ ...hint, color: "#8a3b1d", margin: "10px 0 0" }}>
            ⚠ El cobro es real: se te van a debitar ${TEST_UNIT_TOTAL} de la tarjeta.
            Acordate de reembolsarlo desde el panel de Mercado Pago y de apagar
            este toggle cuando termines.
          </p>
        </div>
      )}

      <form action={action}>
        <input type="hidden" name="test_unit_enabled" value={current ? "0" : "1"} />
        <button
          type="submit"
          disabled={pending}
          onClick={(e) => {
            if (
              !current &&
              !confirm(
                `Vas a habilitar la unidad de prueba.\n\nQueda cobrable por tarjeta a $${TEST_UNIT_TOTAL} REALES para cualquiera que tenga el link. El resto del sitio no cambia.\n\n¿Seguro?`,
              )
            ) {
              e.preventDefault();
            }
          }}
          style={{
            padding: "13px 30px",
            background: pending ? "#8a8170" : current ? "#23362B" : "#b0741d",
            color: "#F8F5F0",
            border: "none",
            borderRadius: 3,
            cursor: pending ? "default" : "pointer",
            fontSize: 12.5,
            letterSpacing: ".1em",
            textTransform: "uppercase",
          }}
        >
          {pending ? "Guardando…" : current ? "Deshabilitar unidad de prueba" : "Habilitar unidad de prueba"}
        </button>
      </form>

      {state?.ok && (
        <p style={{ fontSize: 13, color: "#3f8f5f", marginTop: 14 }}>
          Guardado. Recargá esta página para ver el estado nuevo.
        </p>
      )}
      {state?.error && (
        <p role="alert" style={{ fontSize: 13, color: "#8a3b1d", marginTop: 14 }}>
          {state.error}
        </p>
      )}
    </div>
  );
}

const card: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E7E0D4",
  borderRadius: 8,
  padding: 24,
};

const h2: React.CSSProperties = {
  fontFamily: "'Cormorant Garamond', serif",
  fontWeight: 500,
  fontSize: 22,
  margin: 0,
};

const hint: React.CSSProperties = {
  fontSize: 12.5,
  color: "#6b665d",
  lineHeight: 1.6,
  margin: "0 0 16px",
};
```

- [ ] **Step 6: Mount it in the page**

En `app/admin/configuracion/page.tsx`, agregá el import debajo del de `ModeToggle`:

```ts
import { TestUnitToggle } from "./TestUnitToggle";
```

Reemplazá la línea del `<ModeToggle ... />`:

```tsx
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <ModeToggle current={settings.bookingMode} overridden={hasBookingModeOverride()} />
        <TestUnitToggle current={settings.testUnitEnabled} />
      </div>
```

- [ ] **Step 7: Run tests and tsc**

Run: `pnpm test && npx tsc --noEmit`
Expected: verde.

- [ ] **Step 8: Verify in the browser**

Levantá el dev server, entrá a `/admin/configuracion` con un email de `ADMIN_EMAILS`.

Expected: aparece la tarjeta "Unidad de prueba" en estado "Deshabilitada", sin link visible. Al hacer click en "Habilitar" sale el `confirm`; aceptando, recargando la página, el estado pasa a "HABILITADA" y aparecen el link y la advertencia del cobro real. Deshabilitala de nuevo antes de seguir.

- [ ] **Step 9: Commit**

```bash
git add app/admin/configuracion/TestUnitToggle.tsx app/admin/configuracion/actions.ts app/admin/configuracion/page.tsx tests/admin/actions.test.ts
git commit -m "feat(admin): toggle de la unidad de prueba en configuracion"
```

---

### Task 8: Documentación y cierre

Deja escrito en el repo lo que la próxima persona necesita saber.

**Files:**
- Modify: `.env.example`
- Modify: `README.md`

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: nada de código.

- [ ] **Step 1: Document the env var**

En `.env.example`, debajo de la línea 16 (`ARUMA_CAL_IRUPE=`):

```
# Unidad de prueba (toggle en /admin/configuracion). Calendario propio y
# separado: los eventos del test nunca tocan disponibilidad real.
# ARUMA_ICS_PRUEBA NO se define a propósito — las env vars de Netlify están en
# 4016/4096 bytes y no entra. Sin ella la disponibilidad cae al stub fail-open,
# que contra un calendario de test vacío da el mismo resultado.
ARUMA_CAL_PRUEBA=
```

- [ ] **Step 2: Document the feature in the README**

Agregá una sección al `README.md`, después de la que describe `/admin/configuracion`:

```markdown
### Unidad de prueba (test end-to-end del cobro)

Unidad de alojamiento que no existe, habilitable desde `/admin/configuracion`,
para verificar la cadena completa de una reserva pagada — cobro con tarjeta,
evento de calendario, fila en `reservations`, email al huésped con comprobante
PDF y aviso al dueño — sin cobrarle una estadía real a nadie.

Cobra **$2500 fijos** (`TEST_UNIT_TOTAL` en `lib/reservation/test-unit.ts`,
único lugar donde vive el monto). No aparece en el home, tarifas, buscador,
sitemap ni JSON-LD: se llega solo por el link que muestra el panel.

Es la **única** unidad que se puede cobrar con el sitio en modo WhatsApp. Esa
excepción existe para poder correr el test con el sitio cerrado al público, sin
abrir una ventana en la que un huésped real pueda pagar una estadía real.

**Requisitos:** `ARUMA_CAL_PRUEBA` en el entorno, y ese calendario compartido con
la service account (`GOOGLE_SERVICE_ACCOUNT_JSON` → `client_email`) con permiso
"Hacer cambios en los eventos". Sin el permiso, `createBookingEvent` tira 403 y
la tarjeta queda cobrada sin reserva.

**Runbook:** ver `docs/superpowers/specs/2026-07-27-unidad-prueba-e2e-design.md`.
```

- [ ] **Step 3: Run the full suite one last time**

Run: `pnpm test && npx tsc --noEmit && pnpm lint && pnpm build`
Expected: los cuatro en verde. El `build` es el que confirma que las páginas
estáticas de `[locale]` siguen prerenderizando.

- [ ] **Step 4: Commit and push**

```bash
git add .env.example README.md
git commit -m "docs: unidad de prueba para el test e2e del cobro"
git push
```

- [ ] **Step 5: Deploy the env var**

`ARUMA_CAL_PRUEBA` ya está seteada en Netlify (contexto `all`, verificada el
2026-07-27). El push del Step 4 dispara el deploy que la toma.

Verificá que el deploy terminó en verde antes de correr el test en vivo.

---

## Runbook del test en vivo

Una vez desplegado. Está en el spec, repetido acá para no tener que cambiar de archivo.

**Antes de empezar**

- [ ] Confirmar que el calendario "Aruma TEST" está compartido con
  `iguazufalls-bot@calendarchatbot-436913.iam.gserviceaccount.com` con permiso
  "Hacer cambios en los eventos". (Confirmado por el operador el 2026-07-27.)
- [ ] Confirmar que `PAYMENTS_MOCK` y `NEXT_PUBLIC_PAYMENTS_MOCK` valen `0`.

**Corrida**

- [ ] `/admin/configuracion` → habilitar "Unidad de prueba". Copiar el link.
- [ ] Abrir el link en ventana de incógnito. Completar con **un email propio
  real** (es el que recibe la confirmación) y pagar con tarjeta de crédito real.
  **Se cobran $2500 de verdad.**
- [ ] Verificar, en orden:
  - pantalla de confirmación con código de reserva
  - email al huésped con el comprobante PDF adjunto
  - aviso operativo en `arumalodge.iguazu@gmail.com`
  - la reserva listada en `/admin/reservas`
  - el evento en el calendario "Aruma TEST"
  - en el panel de MP → Webhooks → Notificaciones, el `200` de nuestro endpoint

**Cierre**

- [ ] Reembolsar el pago desde el panel de Mercado Pago.
- [ ] Borrar el evento del calendario de prueba.
- [ ] Borrar la fila de `reservations` (opcional).
- [ ] **Apagar el toggle.**
