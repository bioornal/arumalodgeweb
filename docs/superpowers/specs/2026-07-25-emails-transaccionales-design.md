# Emails transaccionales — cierre del bloque C

**Fecha:** 2026-07-25
**Estado:** diseño aprobado, pendiente de plan de implementación

## Contexto

El spec de `2026-07-23-produccion-etapas` dejó los emails como **bloque C
diferido**. El motivo era concreto: Resend con el remitente de prueba
`onboarding@resend.dev` solo entrega al email de la cuenta, no a huéspedes
reales, y no había dominio propio para verificar.

Ese bloqueo ya no existe. `arumalodgeiguazu.com` está comprado, con DNS en
Hostinger, y **el sitio ya se sirve desde ahí** (registro A a `75.2.60.5` de
Netlify; `www` redirige al apex y el apex a `/es`).

Lo que el dominio nunca tuvo es correo: hoy no hay MX, ni SPF, ni DKIM. El único
TXT es la verificación de Search Console.

### Estado del código

Ya existe y está testeado:

- `lib/reservation/email.server.ts` — envío de la confirmación al huésped, con
  deduplicación atómica (`confirmation_email_sent_at`) y fail-soft.
- `lib/reservation/email-template.ts` — plantilla i18n es/en/pt.
- Enganchado en 4 call sites: webhook de MP (rama idempotente y rama nueva),
  `/api/payments`, y la confirmación de transferencia del panel admin.

Falta el remitente, y faltan los otros tres emails.

### El bug de configuración que hay que arreglar

`.env.local` tiene:

```
ARUMA_EMAIL_FROM=Aruma Lodge <arumalodge.iguazu@gmail.com>
```

Eso no puede funcionar nunca: Resend solo envía desde dominios que el emisor
verifica por DNS, y `gmail.com` no es nuestro. Todo envío con ese `from` rebota
con "domain not verified".

## Decisiones tomadas

| Decisión | Elegido | Por qué |
|---|---|---|
| Alcance | Bloque C completo (4 emails + `.ics`) | Se hace una vez y queda cerrado |
| Recepción | `Reply-To` al Gmail actual | Sin MX en la raíz, sin costo, sin espera |
| Dominio en Resend | Raíz `arumalodgeiguazu.com` | Remitente creíble para el huésped; un `send.` como remitente se ve peor |
| Estructura | Módulos por audiencia | Huésped y admin tienen reglas opuestas |
| Deduplicación | Sin columnas nuevas | Ver "Modelo de deduplicación" |

## Arquitectura

`lib/reservation/email.server.ts` y `email-template.ts` se reemplazan por
`lib/reservation/email/`:

| Archivo | Responsabilidad | Depende de |
|---|---|---|
| `client.ts` | Único módulo que importa `resend`. Lee API key, `from` y `Reply-To`. Sin key es no-op con warn. **Nunca propaga excepciones.** | env |
| `guest.ts` | Envíos al huésped: confirmación y liberación | `client`, `guest-templates`, `reservations.server` |
| `guest-templates.ts` | Plantillas i18n es/en/pt. Funciones puras | — |
| `admin.ts` | Avisos al dueño. Español plano, sin branding | `client` |
| `ics-build.ts` | Genera el `VEVENT` del adjunto. Función pura | — |

**Por qué separar por audiencia y no extender los dos archivos actuales:**
`email-template.ts` hoy son 126 líneas para *un* email con 3 idiomas. Cuatro
emails en el mismo archivo lo llevan a ~500 líneas mezclando audiencias con
reglas contrarias: los del huésped son i18n, branded y de entrega estricta a lo
sumo una vez; los del admin son español plano, sin diseño, y priorizan que
lleguen por encima de no duplicarse. Juntos obligan a leer todo para entender
cualquiera.

**Fail-soft centralizado.** Hoy cada call site repite
`try { await send… } catch { console.error }`. Al garantizar en `client.ts` que
el envío nunca tira, esos `try/catch` quedan como ruido y se eliminan de los 4
call sites.

`lib/reservation/ics.ts` **no se toca**: es un parser de disponibilidad. El
generador es un módulo aparte porque no comparte nada con él salvo el formato.

## Los cuatro emails

### 1. Confirmación al huésped (existente)

Se le suma el adjunto `.ics` y el `Reply-To`. Sin otros cambios.

- **Dispara:** webhook de MP, `/api/payments`, confirmación de transferencia.
- **Idioma:** el del huésped (`row.locale`).
- **Dedup:** flip atómico de `confirmation_email_sent_at`, sin cambios.

### 2. Aviso al dueño — reserva nueva

Dos variantes según el método de pago:

- **tarjeta:** "confirmada y agendada". Informativo.
- **transferencia:** "**pendiente**, revisá el comprobante", con link directo a
  `/admin/reservas`.

- **Dispara:** `/api/reservations/transfer` tras `insertReservation`; y en las
  mismas tres rutas de pago con tarjeta donde ya se dispara la confirmación al
  huésped (webhook de MP, ramas idempotente y nueva, más `/api/payments`).
- **Idioma:** español siempre.
- **Dedup:** ninguna extra. El webhook ya corta antes por `existing`.

### 3. Alerta crítica — pago aprobado con fechas ocupadas

Cubre `app/api/webhooks/mercadopago/route.ts:88`, que hoy solo hace
`console.error`. Es plata cobrada sin reserva de la que nadie se entera.

- **Asunto:** con prefijo `[URGENTE]`.
- **Cuerpo:** todo lo necesario para actuar sin abrir otra herramienta —
  `payment_id`, código, unidad, fechas, email y teléfono del huésped — y las dos
  salidas posibles: reembolsar o reubicar.
- **Dedup:** ninguna, **a propósito**. Ver abajo.

### 4. Huésped — transferencia rechazada, fecha liberada

Cubre el `action === "release"` del panel, que hoy libera la fecha en silencio.

- **Dispara:** `app/api/admin/reservations/[id]/route.ts`, rama `release`.
- **Idioma:** el del huésped.
- **Tono:** no acusatorio. No pudimos validar el pago, la fecha quedó liberada,
  escribinos si creés que es un error.
- **Dedup:** la transición de estado a `released` ya ocurre una sola vez.

## Modelo de deduplicación

La confirmación al huésped deduplica con una columna dedicada y un UPDATE
condicional atómico. **No se replica ese patrón** para los emails nuevos: tres
columnas más no escalan y ensucian el esquema para resolver un problema que las
transiciones de estado ya resuelven.

- Emails 2 y 4 viajan sobre transiciones ya guardadas (`existing` en el webhook,
  flip a `released` en el panel).
- El email 3 es **at-least-once deliberado**: que llegue dos veces es molesto,
  que no llegue cuesta dinero.

**Riesgo aceptado:** un reintento de Mercado Pago en el borde exacto puede
duplicar el aviso al dueño. Es un email interno; no justifica una columna.

## Adjunto .ics

`buildBookingIcs` genera un `VEVENT` de **día completo** desde el check-in hasta
el check-out.

- `METHOD:PUBLISH`, no `REQUEST` — no queremos pedirle confirmación al huésped.
- `UID` derivado del código de reserva: si el email se reenvía, el evento se
  actualiza en el calendario del huésped en vez de duplicarse.

Si más adelante se definen horarios fijos de check-in/check-out, se cambia a
evento con hora.

## Configuración manual

### Verificación en Resend

Resend genera los valores; la forma de los registros es:

| Tipo | Nombre | Para qué |
|---|---|---|
| MX | `send.arumalodgeiguazu.com` | bounces y quejas de spam |
| TXT | `send.arumalodgeiguazu.com` | SPF (`v=spf1 include:amazonses.com ~all`) |
| TXT | `resend._domainkey.arumalodgeiguazu.com` | clave pública DKIM |
| TXT | `_dmarc.arumalodgeiguazu.com` | `v=DMARC1; p=none;` |

**El MX va en el subdominio `send.`, no en la raíz.** Por eso esta configuración
no bloquea agregar después un buzón real en `arumalodgeiguazu.com`: las dos
cosas conviven. Se cargan en el panel DNS de Hostinger.

`p=none` en DMARC no rechaza nada, pero habilita reportes y mejora la
entregabilidad.

### Variables de entorno

| Variable | Valor | Nota |
|---|---|---|
| `ARUMA_EMAIL_FROM` | `Aruma Lodge <reservas@arumalodgeiguazu.com>` | reemplaza el Gmail inválido |
| `ARUMA_EMAIL_REPLY_TO` | `arumalodge.iguazu@gmail.com` | nueva |
| `ARUMA_ADMIN_EMAIL` | `arumalodge.iguazu@gmail.com` | nueva. **No** reutilizar `ADMIN_EMAILS`: es la allowlist de login y apunta a la casilla de desarrollo, no a la del negocio |
| `NEXT_PUBLIC_SITE_URL` | `https://arumalodgeiguazu.com` | hoy apunta a `netlify.app` |

`NEXT_PUBLIC_SITE_URL` se inlinea en el build: **cambiarla exige redeploy**. Sin
esto, los emails mandan al huésped a `/mi-reserva` en el dominio viejo.

Las env vars de Netlify están cerca del límite de 4KB. Estas suman poco, pero
conviene verificar después de cargarlas.

## Testing

**Automático.** Las plantillas y `buildBookingIcs` son funciones puras: tests
unitarios siguiendo el patrón de `tests/reservation/email-template.test.ts`.
`client.ts` se mockea en los tests de rutas, como ya se hace hoy.

La mudanza de módulos toca los tests existentes que importan de
`@/lib/reservation/email.server` — entra en el mismo cambio, no queda para
después.

**Manual, no cubierto por tests:**

1. Envío real a la casilla del dueño.
2. Verificar que DKIM y SPF pasen (headers del mensaje recibido).
3. Verificar que no caiga en spam. Un dominio recién estrenado suele empezar
   mal; conviene comprobarlo **antes** de abrir el cobro, no después.
4. Abrir el `.ics` en Google Calendar.

## Fuera de alcance

- **Abrir el cobro online** (`NEXT_PUBLIC_BOOKING_MODE`). Este trabajo lo
  destraba, pero la decisión es aparte y conviene tomarla recién con emails
  reales llegando bien.
- **Buzón propio en el dominio.** Se resuelve con `Reply-To`; el diseño deja la
  puerta abierta.
- **Aplicar `extra_guest_fee` / `base_guests`.** Deuda previa, sin relación.
