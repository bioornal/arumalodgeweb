# Unidad de prueba: test end-to-end del cobro con tarjeta + emails

**Fecha:** 2026-07-27
**Estado:** diseño aprobado, pendiente de implementación

## Problema

Hoy no hay forma de probar la cadena completa de una reserva pagada sin cobrarle
una estadía real a alguien.

Lo que ya existe no alcanza. `/admin/pago-prueba` + `/api/admin/test-payment`
cobran $1000 reales con el Brick productivo de Mercado Pago, pero **a propósito**
mandan `metadata: { test_payment: true }` sin `unit_id`. El webhook lee ese
metadata, no encuentra unidad válida y hace no-op. Consecuencia: no se crea
reserva, no se escribe en `reservations`, no se toca el calendario y **no se
dispara ningún email de Resend**. Valida que la pasarela cobra; no valida nada
de lo que pasa después.

Lo que falta probar es justamente eso: que un pago aprobado produce evento de
calendario, fila en `reservations`, email de confirmación al huésped con
invitación de calendario (.ics) adjunta, y aviso operativo al dueño.

## Objetivo

Poder recorrer el flujo real de reserva como si fuéramos un cliente, con una
unidad de alojamiento que no existe, pagando **$2500** con tarjeta de crédito
real, y verificar los cuatro efectos de arriba.

No objetivos:

- Probar el camino de transferencia (`/api/reservations/transfer`). El test es
  con tarjeta. La unidad de prueba queda explícitamente excluida de esa ruta.
- Probar el modo mock (`PAYMENTS_MOCK`). Ya existe y no ejercita MP real.
- Sustituir tests unitarios. Esto es una herramienta de verificación manual.

## Restricciones descubiertas

Cuatro hechos del código actual que condicionan el diseño:

1. **`/api/payments` corta con `503 bookings_paused`** si el sitio está en modo
   WhatsApp (`app/api/payments/route.ts:53`), que es como está producción hoy.
   Sin resolver esto no hay test posible sin abrir el cobro al público.

2. **Las unidades son un union type de 3 miembros** (`UnitSlug` en
   `lib/units.ts:1`, `UnitId` en `lib/reservation/reducer.ts:5`), replicado como
   `VALID_UNITS` en tres rutas de API y en `lib/reservation/search.ts:4`.
   `RateSettings.nightly` es `Record<UnitSlug, number>` y se mapea 1:1 a columnas
   `nightly_*` de `rate_settings`.

3. **Hay dos caminos de calendario, no uno.**
   - Escritura y re-chequeo fail-closed (`createBookingEvent`,
     `isRangeAvailable` en `calendar.server.ts`) usan la **Calendar API** vía
     `ARUMA_CAL_<UNIT>`.
   - El calendario visual del paso de fechas (`getAvailabilityServer` en
     `availability.server.ts:24`) usa el **feed iCal privado** vía
     `ARUMA_ICS_<UNIT>`, y si falta devuelve `{ disabledDates: [], source:
     "stub" }` — o sea, fail-open a "todo disponible".

4. **Las env vars de Netlify están en 4016 de 4096 bytes.** Quedan ~80 bytes de
   margen. Cualquier variable nueva de más de ~80 caracteres rompe el deploy.

De (3) + (4) sale una decisión concreta: se configura **solo**
`ARUMA_CAL_PRUEBA` (~95 bytes, ya seteada) y **no** `ARUMA_ICS_PRUEBA` (~190
bytes, no entraría). Contra un calendario de test recién creado y vacío, el
`stub` fail-open produce el mismo resultado que el feed real: todas las fechas
libres. El camino del dinero — el re-chequeo antes de cobrar — no depende del
ICS, así que no se degrada ninguna garantía.

## Decisiones tomadas

| Pregunta | Decisión |
|---|---|
| ¿Cómo se habilita el checkout? | Excepción para la unidad de prueba. El sitio sigue en modo WhatsApp para el público; solo la unidad de prueba puede cobrarse. |
| ¿Calendario? | Calendar API dedicada (`ARUMA_CAL_PRUEBA`). Sin ICS. |
| ¿Qué son los $2500? | Total final de la estadía, plano. Limpieza $0, sin grossear comisión, sin pasar por `rate_settings`. |
| ¿Visibilidad? | Oculta. Solo por URL directa que entrega el panel. |

## Arquitectura

### Enfoque: tipo ampliado `BookableUnitId`

Se separa el **catálogo público** del **conjunto reservable**:

- `UnitSlug` = `"yvyra" | "amambay" | "irupe"` — no cambia. Es lo que tiene
  precio en `rate_settings`, ficha en `/departamentos`, entrada en el sitemap y
  en el JSON-LD. Los módulos de pricing (`pricing.ts`, `method-pricing.ts`,
  `rate-settings.ts`, `rates.server.ts`) siguen tipados con `UnitSlug` y **no se
  tocan**.
- `BookableUnitId` = `UnitSlug | "prueba"` — el conjunto que el pipeline de
  reserva acepta: disponibilidad, calendario, pagos, webhook, persistencia.

`UnitId` en `reducer.ts` pasa a ser `BookableUnitId`. TypeScript señala uno por
uno cada `Record<UnitId, …>` que hay que completar, que es exactamente la
propiedad que queremos: nada queda sin cubrir por olvido.

Se descartaron:

- **Unidad completa en el catálogo** (`UnitSlug` a 4 miembros): obliga a columna
  `nightly_prueba` en `rate_settings`, textos e imágenes en es/en/pt, página de
  departamento, y a excluirla a mano de home, tarifas, sitemap y JSON-LD. ~25
  archivos y una migración para una herramienta temporal.
- **Ruta paralela `/api/admin/reserva-prueba`**: duplicar `/api/payments` con
  monto fijo. Cero cambios en código productivo, pero se probaría una *copia* del
  flujo — si el real se rompe, el test sigue en verde. Es el mismo defecto del
  `pago-prueba` actual, un escalón más arriba.

### Componente nuevo: `lib/reservation/test-unit.ts`

Dueño único de todo lo relativo al modo prueba. Módulo puro, sin imports de
server, testeable en Vitest.

```ts
export const TEST_UNIT_ID = "prueba";
export const TEST_UNIT_TOTAL = 2500; // ARS, total final de la estadía
export const TEST_UNIT: Unit = {
  slug: TEST_UNIT_ID,
  name: "UNIDAD DE PRUEBA — no es una reserva real",
  specs: { guests: 6, bedrooms: 1, baths: 1, area: 1 },
};
export function isTestUnit(id: string): boolean;

/** Único lugar que decide el monto de una reserva, servidor y cliente. */
export function checkoutTotal(
  settings: RateSettings,
  method: PaymentMethod,
  unitId: BookableUnitId,
  nights: number,
): number {
  return isTestUnit(unitId) ? TEST_UNIT_TOTAL : methodTotal(settings, method, unitId, nights);
}
```

El monto vive acá y en ningún otro lado — mismo patrón que el `TEST_AMOUNT` de
`app/api/admin/test-payment/route.ts:10`. Nunca viaja desde el cliente: el
servidor lo recalcula con `checkoutTotal`, no lo lee del request.

`specs.guests` es 6 y no 8 porque `parseGuests` en `search.ts:13` acepta como
máximo 6; un valor mayor sería inalcanzable desde la URL.

### El toggle

Columna nueva en la tabla de fila única que ya existe:

```sql
alter table public.site_settings
  add column if not exists test_unit_enabled boolean not null default false;
```

Se suma a `SiteSettings` en `lib/site-settings.ts` siguiendo el mismo patrón que
`bookingMode`: campo opcional en `SiteSettingsRow` (puede faltar si no se corrió
el ALTER), parseo defensivo en `rowToSiteSettings`, default `false` en
`DEFAULT_SITE_SETTINGS`, y el mismo memo de 30s de `site-settings.server.ts`.

**Persistencia con update dirigido, no merge.** `saveSiteSettings` hace un
`upsert` de todas las columnas. Reusarlo para guardar el toggle exigiría leer el
estado actual y mergear — y como `getSiteSettings()` devuelve el default cerrado
ante error, un blip de Supabase en medio del merge escribiría `booking_mode =
'whatsapp'` pisando un `'online'` legítimo. Por eso el toggle usa una función
propia:

```ts
// site-settings.server.ts
export async function saveTestUnitEnabled(enabled: boolean): Promise<void>
// → update({ test_unit_enabled: enabled }).eq("id", 1)
```

Toca una sola columna y no puede clobberear `booking_mode`.

### Compuertas: dónde se lee el flag

El flag se lee **siempre server-side**. El cliente nunca decide si se puede
cobrar — misma regla que `bookingMode`.

| Ubicación | Cambio |
|---|---|
| `app/api/payments/route.ts:53` | El corte `bookings_paused` se saltea **solo si** `unitId === TEST_UNIT_ID` **y** el flag está ON. Cualquier otra unidad sigue bloqueada en modo WhatsApp. |
| `app/api/payments/route.ts` (validación) | `isUnitId` acepta `"prueba"` únicamente con el flag ON. |
| `app/api/payments/route.ts` (total) | Usa `checkoutTotal(...)` en lugar de `methodTotal(...)` directo. |
| `app/api/payments/route.ts` (`getUnit`) | Si es la unidad de prueba → `TEST_UNIT`, no `getUnit(unitId)`. |
| `app/api/availability/[unitId]/route.ts` | Acepta `"prueba"` con el flag ON. |
| `app/[locale]/reservas/page.tsx:42` | No redirige a `/tarifas` cuando el deep-link trae `unit=prueba` y el flag está ON. Pasa `allowTestUnit` a `ReservaFlow`. |
| `lib/reservation/search.ts` | `parseCheckoutQuery(sp, opts?: { allowTestUnit?: boolean })`. Default `false`: quien no opte explícitamente sigue rechazando `"prueba"`. |
| `components/reservas/ReservaFlow.tsx` | Recibe `allowTestUnit` por props desde el server y se lo pasa a `parseCheckoutQuery`. |
| `app/api/webhooks/mercadopago/route.ts:17` | Acepta `"prueba"` **sin consultar el flag**. |
| `lib/reservation/calendar.server.ts:6` | Entrada `prueba: "ARUMA_CAL_PRUEBA"` en `CAL_ENV_BY_UNIT`. `resolveCalendarId` ya deriva `ARUMA_CAL_${unitId.toUpperCase()}`, así que funciona igual; la entrada existe para satisfacer el `Record<UnitId, string>`. |
| `lib/reservation/availability.server.ts:8` | Entrada `prueba: "ARUMA_ICS_PRUEBA"` en `ENV_BY_UNIT`. La env var no se configura a propósito → `stub` fail-open. |
| `app/api/reservations/transfer/route.ts` | **Sin cambios.** La unidad de prueba queda excluida del camino de transferencia. |

### Camino de precio en el cliente

El total no se calcula solo en el servidor: el checkout lo recalcula del lado del
cliente para mostrarlo. Dos lugares, y los dos rompen con la unidad de prueba si
no se tocan:

- `components/reservas/OrderSummary.tsx:27` hace `rates.nightly[state.unitId]`.
  Con `"prueba"` da `undefined` → `NaN` en el desglose.
- `components/reservas/StepPago.tsx:36` hace
  `methodTotal(settings, "card", state.unitId, nights)` y pasa el resultado al
  Brick como `initialization={{ amount: total }}`. Con `NaN` el Brick **no
  renderiza**: no habría dónde cargar la tarjeta.

Cuando `UnitId` se amplíe, esto además va a ser un error de compilación —
`MethodRates.nightly` sigue siendo `Record<UnitSlug, number>` y `state.unitId`
pasa a ser más ancho. Es la propiedad que buscábamos del enfoque: TypeScript no
deja pasar el hueco en silencio.

Se resuelve con `checkoutTotal` como fuente única: `StepPago` la llama en vez de
`methodTotal`, y `/api/payments` llama a la misma función. El monto que se
muestra y el que se cobra salen de la misma línea de código.

`OrderSummary` además necesita el desglose, no solo el total. Para la unidad de
prueba muestra una sola línea plana ("Estadía de prueba — $2500"), sin
`nightly × noches` ni línea de limpieza, porque el precio no depende de las
noches.

**Selector de método:** `StepPago.tsx:150` (`MethodTabs`) ofrece tarjeta y
transferencia. Como la unidad de prueba está excluida de
`/api/reservations/transfer`, elegir transferencia llevaría a un rechazo del
servidor recién al final. `MethodTabs` no se renderiza para la unidad de prueba
y el método queda fijo en `card`.

El webhook es el único que ignora el flag, y es deliberado: Mercado Pago puede
entregar la notificación minutos después, cuando el toggle ya está apagado. Si
el webhook consultara el flag, apagar el toggle justo después de pagar mataría
el segundo camino de confirmación — que es parte de lo que queremos verificar.
Además no agrega superficie: el webhook solo actúa sobre pagos que MP ya aprobó
y que llevan metadata emitida por nuestro propio servidor.

### UI del panel

`app/admin/configuracion/page.tsx` suma un `<TestUnitToggle>` debajo del
`<ModeToggle>` existente, mismo lenguaje visual (`card`, `h2`, `hint`) y mismo
patrón `useActionState` + server action.

Cuando está ON muestra el link directo listo para copiar, con fechas calculadas
lejos en el futuro para no colisionar con nada:

```
/es/reservas?unit=prueba&checkIn=<hoy+365>&checkOut=<hoy+366>&guests=2
```

Cuando está OFF, el botón pide confirmación antes de prender (igual que el
`ModeToggle` al abrir el cobro), con el texto de que se van a poder cobrar $2500
reales.

### Emails

Sin cambios en el código de emails. Los templates renderizan con
`unit_name = "UNIDAD DE PRUEBA — no es una reserva real"`, que es autoevidente
tanto en el mail al huésped como en el aviso a `ARUMA_ADMIN_EMAIL`.

Se descartó prefijar los asuntos con `[PRUEBA]`: agregaría una rama al código de
emails, y una rama en el código de emails es precisamente lo que el test no
estaría probando. Mejor fidelidad que cosmética.

El email de confirmación va a la dirección que se tipee en el formulario, así
que el operador usa una casilla propia. El aviso operativo va a
`ARUMA_ADMIN_EMAIL` (`arumalodge.iguazu@gmail.com`), la casilla real del
negocio: conviene avisarle a quien la mire.

## Manejo de errores

**Fail-safe asimétrico, en la misma dirección que el resto del código.** Si
Supabase no responde, `getSiteSettings()` devuelve `DEFAULT_SITE_SETTINGS` →
`testUnitEnabled: false` → la unidad de prueba desaparece y el sitio queda
exactamente como está hoy. Un blip de red nunca abre un camino de cobro.

**Si el toggle queda prendido por olvido:** la unidad no es alcanzable desde
ninguna navegación del sitio, no está en el sitemap ni en el JSON-LD, y no la
lista `getRatesForRange`. Aunque alguien adivinara la URL exacta, solo podría
cobrarse $2500 a sí mismo, sin bloquear disponibilidad de ninguna unidad real
(calendario propio y separado).

**Si el calendario de prueba no está compartido en absoluto (o falta
`ARUMA_CAL_PRUEBA`):** `isRangeAvailable` corre antes que el cobro y falla ahí
mismo — `/api/payments` responde 502, **no se cobra nada**. Molesto pero
inocuo.

**Si está compartido en modo solo lectura ("Ver todos los detalles de los
eventos") en vez de escritura:** ahí sí es plata. `isRangeAvailable` hace
`events.list`, que sólo necesita lectura, así que pasa igual. El cobro se
dispara. Recién después `createBookingEvent` intenta `events.insert` y tira
403 — `/api/payments` responde 502 y se dispara `alertAdminPaymentWithoutSlot`,
pero **la tarjeta ya quedó cobrada**. Es el mismo comportamiento que con una
unidad real; hay que reembolsar a mano. El permiso de escritura se verifica
antes de la primera corrida.

## Testing

Unitarios en `tests/`, siguiendo lo que ya existe:

- `search.test.ts` — `parseCheckoutQuery` rechaza `"prueba"` sin `allowTestUnit`
  y la acepta con `allowTestUnit: true`. Cubre el default seguro.
- `site-settings.test.ts` — `rowToSiteSettings` con `test_unit_enabled` ausente,
  `null` y con un valor no booleano → `false` en los tres casos.
- `test-unit.test.ts` — `checkoutTotal` devuelve exactamente 2500 para la unidad
  de prueba con 1, 3 y 7 noches, y con `method` en `"card"` y en `"transfer"`.
  Para una unidad real delega en `methodTotal` sin alterar el resultado.
- `method-pricing.test.ts` — `methodRates` sigue devolviendo exactamente las 3
  unidades del catálogo. Es la red que detecta si la unidad de prueba se filtra
  al pricing público.
- `rates.server.test.ts` — `getRatesForRange` no incluye `"prueba"`.

## Configuración

| Variable | Valor | Estado |
|---|---|---|
| `ARUMA_CAL_PRUEBA` | ID del calendario "Aruma TEST" | ✅ seteada en Netlify (contexto `all`) |
| `ARUMA_ICS_PRUEBA` | — | **No se configura.** No entra en el presupuesto de 4KB y el fail-open la hace innecesaria. |

Paso manual, fuera del código: el calendario "Aruma TEST" tiene que estar
compartido con `iguazufalls-bot@calendarchatbot-436913.iam.gserviceaccount.com`
con permiso **"Hacer cambios en los eventos"**. Confirmado por el operador el
2026-07-27.

SQL a correr en el editor de Supabase: el `alter table` de arriba, agregado
también al bloque `site_settings` de `supabase/setup.sql`.

## Runbook del test en vivo

**Corrida**

1. `/admin/configuracion` → prender "Unidad de prueba". Copiar el link.
2. Abrir el link en ventana de incógnito. Completar con **un email propio real**
   (es el que recibe la confirmación) y pagar con tarjeta de crédito real.
   **Se cobran $2500 de verdad.**
3. Verificar en orden:
   - pantalla de confirmación con código de reserva
   - email al huésped con la invitación de calendario (.ics) adjunta
   - aviso operativo en `arumalodge.iguazu@gmail.com`
   - la reserva listada en `/admin/reservas`
   - el evento en el calendario "Aruma TEST"
   - en el panel de MP → Webhooks → Notificaciones, el `200` de nuestro endpoint

**Cierre**

4. Reembolsar el pago desde el panel de Mercado Pago.
5. Borrar el evento del calendario de prueba y, si se quiere, la fila de
   `reservations`.
6. **Apagar el toggle.**

## Deuda conocida (fuera de alcance)

Las env vars de Netlify están en 4016 de 4096 bytes. Los dos gordos son
`GOOGLE_SERVICE_ACCOUNT_JSON` (~1.8KB) y los tres `ARUMA_ICS_*` (~570 bytes
juntos). La próxima variable que alguien agregue rompe el deploy. Merece su
propio ciclo de diseño.
