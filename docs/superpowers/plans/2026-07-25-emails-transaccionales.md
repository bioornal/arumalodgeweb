# Emails transaccionales — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar el bloque C — cuatro emails transaccionales funcionando sobre el dominio propio `arumalodgeiguazu.com`.

**Architecture:** `lib/reservation/email.server.ts` y `email-template.ts` se reemplazan por `lib/reservation/email/`, separado por audiencia: `client.ts` (único que habla con Resend, nunca lanza), `guest.ts` + `guest-templates.ts` (i18n es/en/pt), `admin.ts` (español plano). El generador de `.ics` va aparte en `lib/reservation/ics-build.ts`.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Resend 6.14, Vitest, Supabase, pnpm.

Spec: [`docs/superpowers/specs/2026-07-25-emails-transaccionales-design.md`](../specs/2026-07-25-emails-transaccionales-design.md)

## Global Constraints

- **`client.ts` nunca propaga excepciones.** Devuelve `boolean`. Ningún call site debe envolver un envío en `try/catch`.
- **Un email que falla no puede romper una reserva.** El envío va siempre después de persistir.
- **Emails al huésped:** i18n es/en/pt, tomando el idioma de `row.locale`.
- **Emails al dueño:** español siempre, sin i18n, sin branding.
- **No se agregan columnas a la tabla `reservations`.** La deduplicación se apoya en transiciones de estado ya existentes.
- **La alerta crítica es at-least-once a propósito.** No agregarle deduplicación.
- Paleta de los emails al huésped, ya usada en la plantilla actual: fondo `#F8F5F0`, texto `#23362B`, secundario `#5b5347`, tenue `#6b665d`, bordes `#ece5d8`, botón `#A04B2A`.
- Correr tests con `pnpm vitest run <archivo>`. Verificación completa: `pnpm test && npx tsc --noEmit`.
- Commits en español, sin tildes en el subject (convención del repo).

---

### Task 1: `client.ts` — el único que habla con Resend

**Files:**
- Create: `aruma-web/lib/reservation/email/client.ts`
- Test: `aruma-web/tests/reservation/email-client.test.ts`

**Interfaces:**
- Consumes: nada (primera tarea).
- Produces:
  ```ts
  export type EmailAttachment = { filename: string; content: string; contentType?: string };
  export type SendEmailInput = {
    to: string; subject: string; html: string; text: string;
    attachments?: EmailAttachment[];
  };
  export async function sendEmail(input: SendEmailInput): Promise<boolean>;
  ```
  `content` va en **base64**. `sendEmail` devuelve `true` solo si Resend aceptó el mensaje.

- [ ] **Step 1: Write the failing test**

Create `aruma-web/tests/reservation/email-client.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const send = vi.fn();
vi.mock("resend", () => ({
  // function expression (no arrow): el mock se invoca con `new Resend(...)`
  Resend: vi.fn().mockImplementation(function () { return { emails: { send } }; }),
}));

import { sendEmail } from "@/lib/reservation/email/client";

const INPUT = { to: "juan@test.com", subject: "Hola", html: "<p>Hola</p>", text: "Hola" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("ARUMA_EMAIL_FROM", "Aruma <test@aruma.test>");
  vi.stubEnv("ARUMA_EMAIL_REPLY_TO", "");
  send.mockResolvedValue({ data: { id: "email-1" }, error: null });
});

describe("sendEmail", () => {
  it("envía con el from configurado y devuelve true", async () => {
    const ok = await sendEmail(INPUT);
    expect(ok).toBe(true);
    const arg = send.mock.calls[0][0];
    expect(arg.from).toBe("Aruma <test@aruma.test>");
    expect(arg.to).toBe("juan@test.com");
    expect(arg.subject).toBe("Hola");
  });

  it("agrega replyTo solo si la env var está seteada", async () => {
    await sendEmail(INPUT);
    expect(send.mock.calls[0][0].replyTo).toBeUndefined();

    vi.stubEnv("ARUMA_EMAIL_REPLY_TO", "dueno@test.com");
    await sendEmail(INPUT);
    expect(send.mock.calls[1][0].replyTo).toBe("dueno@test.com");
  });

  it("pasa los adjuntos tal cual", async () => {
    await sendEmail({ ...INPUT, attachments: [{ filename: "r.ics", content: "YmFzZTY0" }] });
    expect(send.mock.calls[0][0].attachments).toEqual([{ filename: "r.ics", content: "YmFzZTY0" }]);
  });

  it("sin RESEND_API_KEY → no envía y devuelve false", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    expect(await sendEmail(INPUT)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it("si Resend devuelve error → false, no lanza", async () => {
    send.mockResolvedValue({ data: null, error: { message: "domain not verified" } });
    expect(await sendEmail(INPUT)).toBe(false);
  });

  it("si Resend tira → false, no lanza", async () => {
    send.mockRejectedValue(new Error("resend down"));
    await expect(sendEmail(INPUT)).resolves.toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/reservation/email-client.test.ts`

Expected: FAIL — no resuelve `@/lib/reservation/email/client`.

- [ ] **Step 3: Write the implementation**

Create `aruma-web/lib/reservation/email/client.ts`:

```ts
import { Resend } from "resend";

export type EmailAttachment = {
  filename: string;
  /** Contenido codificado en base64. */
  content: string;
  contentType?: string;
};

export type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
};

const DEFAULT_FROM = "Aruma Lodge <onboarding@resend.dev>";

/**
 * Único punto del código que habla con Resend.
 *
 * Contrato: NUNCA lanza. Devuelve true solo si Resend aceptó el mensaje.
 * Por eso los call sites no envuelven los envíos en try/catch: un email que
 * falla se loguea y se pierde, pero jamás rompe una reserva.
 */
export async function sendEmail(input: SendEmailInput): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn(`[email] RESEND_API_KEY ausente; no se envía "${input.subject}"`);
    return false;
  }

  try {
    const replyTo = process.env.ARUMA_EMAIL_REPLY_TO;
    const { error } = await new Resend(apiKey).emails.send({
      from: process.env.ARUMA_EMAIL_FROM ?? DEFAULT_FROM,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      ...(replyTo ? { replyTo } : {}),
      ...(input.attachments ? { attachments: input.attachments } : {}),
    });
    if (error) {
      console.error(`[email] Resend rechazó "${input.subject}":`, error);
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      `[email] envío falló "${input.subject}":`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/reservation/email-client.test.ts`

Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/reservation/email/client.ts tests/reservation/email-client.test.ts
git commit -m "feat(email): cliente Resend centralizado que nunca lanza"
```

---

### Task 2: Mudar los emails del huésped a `lib/reservation/email/`

Refactor puro: **no cambia ningún comportamiento observable**. Los tests existentes deben seguir verdes con solo cambiar rutas de import.

**Files:**
- Rename: `aruma-web/lib/reservation/email-template.ts` → `aruma-web/lib/reservation/email/guest-templates.ts`
- Create: `aruma-web/lib/reservation/email/format.ts`
- Create: `aruma-web/lib/reservation/email/guest.ts`
- Delete: `aruma-web/lib/reservation/email.server.ts`
- Rename: `aruma-web/tests/reservation/email-server.test.ts` → `aruma-web/tests/reservation/email-guest.test.ts`
- Modify: `aruma-web/tests/reservation/email-template.test.ts` (import)
- Modify: `aruma-web/app/api/webhooks/mercadopago/route.ts:9,79,113`
- Modify: `aruma-web/app/api/payments/route.ts:17,202`
- Modify: `aruma-web/app/api/admin/reservations/[id]/route.ts:5,34`
- Modify: `aruma-web/tests/reservation/webhook-route.test.ts:27`
- Modify: `aruma-web/tests/reservation/payments-route.test.ts:29`
- Modify: `aruma-web/tests/admin/actions.test.ts:23`

**Interfaces:**
- Consumes: `sendEmail` de `./client` (Task 1).
- Produces:
  ```ts
  // lib/reservation/email/guest-templates.ts — sin cambios de API
  export type EmailLocale = "es" | "en" | "pt";
  export type BuiltEmail = { subject: string; html: string; text: string };
  export function buildConfirmationEmail(input: ConfirmationEmailInput): BuiltEmail;

  // lib/reservation/email/guest.ts
  export async function sendConfirmationEmailOnce(code: string): Promise<void>;

  // lib/reservation/email/format.ts — helpers compartidos con admin.ts (Task 5)
  export function esc(s: string): string;
  export function money(total: number): string;
  ```

- [ ] **Step 1: Mover los archivos con git**

```bash
mkdir -p lib/reservation/email
git mv lib/reservation/email-template.ts lib/reservation/email/guest-templates.ts
git mv tests/reservation/email-server.test.ts tests/reservation/email-guest.test.ts
git rm lib/reservation/email.server.ts
```

- [ ] **Step 2: Extraer los helpers compartidos a `format.ts`**

`esc` y `money` hoy son privados de `email-template.ts`, y `admin.ts` (Task 5) los
necesita igual. Se extraen ahora para no terminar con dos copias.

Create `aruma-web/lib/reservation/email/format.ts`, moviendo el cuerpo de las dos
funciones tal cual estaban:

```ts
/** Escapa texto para interpolarlo en el HTML de un email. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!),
  );
}

/** Total en pesos, con separadores de miles es-AR. */
export function money(total: number): string {
  return `$${new Intl.NumberFormat("es-AR").format(total)}`;
}
```

En `guest-templates.ts`, borrar las definiciones locales de `esc` (líneas 60-64) y
`money` (líneas 73-75) y agregar el import:

```ts
import { esc, money } from "./format";
```

`fmtDate` **se queda en `guest-templates.ts`**: depende de `LOCALE_TAG` y solo la
usan las plantillas del huésped. Los emails del dueño son siempre en español y
muestran las fechas ISO crudas.

- [ ] **Step 3: Crear `guest.ts`**

Create `aruma-web/lib/reservation/email/guest.ts`. Es el contenido del viejo `email.server.ts` con dos cambios: importa `sendEmail` en vez de instanciar `Resend`, y el `from` ya no se resuelve acá.

```ts
import { markConfirmationEmailSent } from "@/lib/reservation/reservations.server";
import { buildConfirmationEmail, type EmailLocale } from "./guest-templates";
import { sendEmail } from "./client";

function normLocale(v: unknown): EmailLocale {
  return v === "en" || v === "pt" ? v : "es";
}

/**
 * Envía el email de confirmación al huésped, exactamente una vez por reserva.
 * - Deduplica vía markConfirmationEmailSent (flip atómico).
 * - Sin RESEND_API_KEY: no-op SIN marcar, para no perder el envío al configurar.
 */
export async function sendConfirmationEmailOnce(code: string): Promise<void> {
  if (!process.env.RESEND_API_KEY) {
    console.warn(`[email] RESEND_API_KEY ausente; no se envía confirmación (code ${code})`);
    return;
  }

  try {
    const row = await markConfirmationEmailSent(code);
    if (!row) return; // ya enviado o code inexistente

    const locale = normLocale(row.locale);
    const base = process.env.NEXT_PUBLIC_SITE_URL ?? "";
    const miReservaUrl = `${base}/${locale}/mi-reserva?code=${encodeURIComponent(row.code)}`;

    const { subject, html, text } = buildConfirmationEmail({
      code: row.code,
      unitName: row.unit_name,
      firstName: row.first_name,
      checkIn: row.check_in,
      checkOut: row.check_out,
      nights: row.nights,
      guests: row.guests,
      total: row.total,
      locale,
      miReservaUrl,
    });

    await sendEmail({ to: row.email, subject, html, text });
  } catch (err) {
    console.error(
      `[email] confirmación falló (code ${code}):`,
      err instanceof Error ? err.message : err,
    );
  }
}
```

> El chequeo de `RESEND_API_KEY` **queda acá además de en `client.ts`**. No es redundancia: sin él, `markConfirmationEmailSent` marcaría la reserva como enviada aunque el envío no ocurra, y ese email se perdería para siempre. Hay un test que lo cubre.

- [ ] **Step 4: Actualizar los imports de los tests**

En `tests/reservation/email-guest.test.ts`, línea 14:

```ts
import { sendConfirmationEmailOnce } from "@/lib/reservation/email/guest";
```

En `tests/reservation/email-template.test.ts`, cambiar `@/lib/reservation/email-template` por `@/lib/reservation/email/guest-templates`.

En `tests/reservation/webhook-route.test.ts:27`, `tests/reservation/payments-route.test.ts:29` y `tests/admin/actions.test.ts:23`, cambiar el path del `vi.mock`:

```ts
vi.mock("@/lib/reservation/email/guest", () => ({
  sendConfirmationEmailOnce: (...a: unknown[]) => sendConfirmationEmailOnce(...a),
}));
```

- [ ] **Step 5: Actualizar los call sites y sacar los try/catch**

`client.ts` ya garantiza que nada lance, así que los `try/catch` alrededor de los envíos son ruido.

En `app/api/webhooks/mercadopago/route.ts` línea 9:

```ts
import { sendConfirmationEmailOnce } from "@/lib/reservation/email/guest";
```

Líneas 79-80 y 113-114, reemplazar cada bloque por una sola línea:

```ts
      await sendConfirmationEmailOnce(code);
```

En `app/api/payments/route.ts` línea 17, el mismo cambio de import; líneas 202-203 pasan a:

```ts
    await sendConfirmationEmailOnce(code);
```

En `app/api/admin/reservations/[id]/route.ts` línea 5, el mismo cambio de import; líneas 34-35 pasan a:

```ts
      await sendConfirmationEmailOnce(r.code);
```

- [ ] **Step 6: Verificar que todo sigue verde**

Run: `pnpm test && npx tsc --noEmit`

Expected: PASS. Ningún test debería haber cambiado de comportamiento — solo de ruta. Si algún test falla por algo que no sea un import, la mudanza cambió comportamiento y hay que revisarlo antes de seguir.

- [ ] **Step 7: Commit**

```bash
git add -A lib/reservation tests app/api
git commit -F - <<'EOF'
refactor(email): mudar los emails del huesped a lib/reservation/email/

Separa por audiencia antes de sumar los emails del admin. El transporte
queda en client.ts, que nunca lanza: por eso desaparecen los try/catch
alrededor de cada envio en los 4 call sites.

Sin cambios de comportamiento.
EOF
```

---

### Task 3: Adjunto `.ics` en la confirmación

**Files:**
- Create: `aruma-web/lib/reservation/ics-build.ts`
- Test: `aruma-web/tests/reservation/ics-build.test.ts`
- Modify: `aruma-web/lib/reservation/email/guest.ts`
- Modify: `aruma-web/tests/reservation/email-guest.test.ts`

**Interfaces:**
- Consumes: `sendEmail` con `attachments` (Task 1).
- Produces:
  ```ts
  export type BookingIcsInput = {
    code: string; unitName: string; checkIn: string; checkOut: string;
  };
  export function buildBookingIcs(input: BookingIcsInput): string;
  ```

> `lib/reservation/ics.ts` **no se toca**: es el parser de disponibilidad y no comparte nada con el generador salvo el formato.

- [ ] **Step 1: Write the failing test**

Create `aruma-web/tests/reservation/ics-build.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { buildBookingIcs } from "@/lib/reservation/ics-build";

const INPUT = {
  code: "ARM-2026-AB12",
  unitName: "Casa Tatú",
  checkIn: "2026-07-02",
  checkOut: "2026-07-05",
};

describe("buildBookingIcs", () => {
  it("genera un VEVENT de día completo con las fechas de la reserva", () => {
    const ics = buildBookingIcs(INPUT);
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART;VALUE=DATE:20260702");
    // DTEND es exclusivo en all-day: coincide con el día de check-out
    expect(ics).toContain("DTEND;VALUE=DATE:20260705");
    expect(ics).toContain("END:VCALENDAR");
  });

  it("usa METHOD:PUBLISH, no REQUEST (no pedimos confirmación al huésped)", () => {
    expect(buildBookingIcs(INPUT)).toContain("METHOD:PUBLISH");
  });

  it("deriva el UID del código: reenviar el email actualiza, no duplica", () => {
    expect(buildBookingIcs(INPUT)).toContain("UID:ARM-2026-AB12@arumalodgeiguazu.com");
  });

  it("termina las líneas en CRLF, como exige RFC 5545", () => {
    const ics = buildBookingIcs(INPUT);
    expect(ics).toContain("\r\n");
    expect(ics.split("\r\n").some((l) => l.endsWith("\n"))).toBe(false);
  });

  it("incluye un DTSTAMP con formato UTC válido", () => {
    expect(buildBookingIcs(INPUT)).toMatch(/DTSTAMP:\d{8}T\d{6}Z/);
  });

  it("escapa las comas y punto y coma del nombre de la unidad", () => {
    const ics = buildBookingIcs({ ...INPUT, unitName: "Casa Tatú, planta alta" });
    expect(ics).toContain("SUMMARY:Aruma Lodge — Casa Tatú\\, planta alta");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/reservation/ics-build.test.ts`

Expected: FAIL — no resuelve `@/lib/reservation/ics-build`.

- [ ] **Step 3: Write the implementation**

Create `aruma-web/lib/reservation/ics-build.ts`:

```ts
export type BookingIcsInput = {
  code: string;
  unitName: string;
  checkIn: string;  // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
};

/** RFC 5545 §3.3.11: en los valores de texto hay que escapar \ ; , y saltos. */
function escText(s: string): string {
  return s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
}

/** YYYY-MM-DD → YYYYMMDD */
function icsDate(iso: string): string {
  return iso.replace(/-/g, "");
}

function icsStamp(now: Date): string {
  return `${now.toISOString().replace(/[-:]/g, "").split(".")[0]}Z`;
}

/**
 * Evento de día completo desde el check-in hasta el check-out.
 *
 * - DTEND en all-day es exclusivo, así que coincide exactamente con la fecha
 *   de check-out sin sumarle un día.
 * - METHOD:PUBLISH y no REQUEST: es informativo, no le pedimos RSVP al huésped.
 * - El UID sale del código de reserva: si el huésped reenvía o recibe de nuevo
 *   el email, el calendario actualiza el evento en vez de duplicarlo.
 */
export function buildBookingIcs(input: BookingIcsInput): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Aruma Lodge//Reservas//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${input.code}@arumalodgeiguazu.com`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART;VALUE=DATE:${icsDate(input.checkIn)}`,
    `DTEND;VALUE=DATE:${icsDate(input.checkOut)}`,
    `SUMMARY:${escText(`Aruma Lodge — ${input.unitName}`)}`,
    "LOCATION:Puerto Iguazú, Misiones, Argentina",
    `DESCRIPTION:${escText(`Código de reserva: ${input.code}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n");
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/reservation/ics-build.test.ts`

Expected: PASS, 6 tests.

- [ ] **Step 5: Adjuntar el .ics en la confirmación**

En `lib/reservation/email/guest.ts`, agregar el import:

```ts
import { buildBookingIcs } from "@/lib/reservation/ics-build";
```

Y reemplazar la llamada a `sendEmail` por:

```ts
    const ics = buildBookingIcs({
      code: row.code,
      unitName: row.unit_name,
      checkIn: row.check_in,
      checkOut: row.check_out,
    });

    await sendEmail({
      to: row.email,
      subject,
      html,
      text,
      attachments: [
        {
          filename: `aruma-${row.code}.ics`,
          content: Buffer.from(ics, "utf8").toString("base64"),
          contentType: "text/calendar; charset=utf-8; method=PUBLISH",
        },
      ],
    });
```

- [ ] **Step 6: Agregar el test del adjunto**

En `tests/reservation/email-guest.test.ts`, dentro del `describe`:

```ts
  it("adjunta el .ics de la reserva", async () => {
    markConfirmationEmailSent.mockResolvedValue(ROW);
    await sendConfirmationEmailOnce("ARM-2026-AB12");
    const [att] = send.mock.calls[0][0].attachments;
    expect(att.filename).toBe("aruma-ARM-2026-AB12.ics");
    expect(att.contentType).toContain("text/calendar");
    expect(Buffer.from(att.content, "base64").toString("utf8")).toContain("BEGIN:VEVENT");
  });
```

- [ ] **Step 7: Run tests**

Run: `pnpm vitest run tests/reservation/ics-build.test.ts tests/reservation/email-guest.test.ts`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add lib/reservation/ics-build.ts tests/reservation/ics-build.test.ts lib/reservation/email/guest.ts tests/reservation/email-guest.test.ts
git commit -F - <<'EOF'
feat(email): adjuntar el .ics de la reserva en la confirmacion

Evento de dia completo, METHOD:PUBLISH y UID derivado del codigo: si el
huesped recibe el mail dos veces, el calendario actualiza en vez de duplicar.

ics.ts no se toca: es el parser de disponibilidad, no comparte nada con esto.
EOF
```

---

### Task 4: Email al huésped cuando se libera la fecha

Hoy el `action === "release"` del panel borra el evento y libera la fecha **en silencio**: el huésped nunca se entera de que su reserva se cayó.

**Files:**
- Modify: `aruma-web/lib/reservation/email/guest-templates.ts`
- Modify: `aruma-web/lib/reservation/email/guest.ts`
- Modify: `aruma-web/app/api/admin/reservations/[id]/route.ts:36-39`
- Test: `aruma-web/tests/reservation/email-template.test.ts`
- Test: `aruma-web/tests/reservation/email-guest.test.ts`
- Modify: `aruma-web/tests/admin/actions.test.ts`

**Interfaces:**
- Consumes: `BuiltEmail`, `EmailLocale`, `sendEmail`, `ReservationRow`.
- Produces:
  ```ts
  // guest-templates.ts
  export type ReleaseEmailInput = {
    code: string; unitName: string; firstName: string;
    checkIn: string; checkOut: string; locale: EmailLocale; whatsappUrl: string;
  };
  export function buildReleaseEmail(input: ReleaseEmailInput): BuiltEmail;

  // guest.ts
  export async function sendReleaseEmail(row: ReservationRow): Promise<void>;
  ```
  `sendReleaseEmail` recibe la fila que el call site **ya tiene**: no hace una consulta extra.

- [ ] **Step 1: Write the failing template test**

En `aruma-web/tests/reservation/email-template.test.ts`, agregar el import de `buildReleaseEmail` y este bloque:

```ts
describe("buildReleaseEmail", () => {
  const INPUT = {
    code: "ARM-2026-AB12",
    unitName: "Casa Tatú",
    firstName: "Juan",
    checkIn: "2026-07-02",
    checkOut: "2026-07-05",
    locale: "es" as const,
    whatsappUrl: "https://wa.me/5493757652002",
  };

  it("nombra el código en el asunto", () => {
    expect(buildReleaseEmail(INPUT).subject).toContain("ARM-2026-AB12");
  });

  it("no culpa al huésped: no dice 'rechazado' ni 'inválido'", () => {
    const { html, text } = buildReleaseEmail(INPUT);
    for (const body of [html, text]) {
      expect(body.toLowerCase()).not.toContain("rechaz");
      expect(body.toLowerCase()).not.toContain("inválid");
    }
  });

  it("ofrece una salida: incluye el link de WhatsApp", () => {
    expect(buildReleaseEmail(INPUT).html).toContain("https://wa.me/5493757652002");
  });

  it("traduce a en y pt", () => {
    expect(buildReleaseEmail({ ...INPUT, locale: "en" }).subject).toContain("could not");
    expect(buildReleaseEmail({ ...INPUT, locale: "pt" }).subject).toContain("não");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/reservation/email-template.test.ts`

Expected: FAIL — `buildReleaseEmail` no está exportado.

- [ ] **Step 3: Implementar la plantilla**

En `lib/reservation/email/guest-templates.ts`, agregar al final:

```ts
export type ReleaseEmailInput = {
  code: string;
  unitName: string;
  firstName: string;
  checkIn: string;
  checkOut: string;
  locale: EmailLocale;
  whatsappUrl: string;
};

type ReleaseCopy = {
  subject: (code: string) => string;
  greeting: (name: string) => string;
  intro: string;
  labels: { code: string; unit: string; checkIn: string; checkOut: string };
  cta: string;
  outro: string;
  footer: string;
};

/**
 * Tono deliberado: no acusatorio. El huésped puede haber pagado bien y haber
 * fallado nosotros al conciliar. Nunca decimos "rechazado" ni "inválido".
 */
const RELEASE_COPY: Record<EmailLocale, ReleaseCopy> = {
  es: {
    subject: (c) => `No pudimos confirmar tu reserva — ${c}`,
    greeting: (n) => `Hola ${n},`,
    intro:
      "No logramos identificar el pago de tu reserva en Aruma Lodge, así que liberamos las fechas para no retenerlas sin confirmar.",
    labels: { code: "Código", unit: "Alojamiento", checkIn: "Check-in", checkOut: "Check-out" },
    cta: "Escribinos por WhatsApp",
    outro:
      "Si ya hiciste la transferencia o creés que hubo un error de nuestra parte, respondé este correo o escribinos por WhatsApp: lo revisamos y, si las fechas siguen libres, te las reservamos de nuevo.",
    footer: "Aruma Lodge · Puerto Iguazú, Misiones",
  },
  en: {
    subject: (c) => `We could not confirm your booking — ${c}`,
    greeting: (n) => `Hi ${n},`,
    intro:
      "We could not identify the payment for your booking at Aruma Lodge, so we released the dates rather than hold them unconfirmed.",
    labels: { code: "Code", unit: "Accommodation", checkIn: "Check-in", checkOut: "Check-out" },
    cta: "Message us on WhatsApp",
    outro:
      "If you already sent the transfer, or you think something went wrong on our end, reply to this email or message us on WhatsApp: we will look into it and, if the dates are still open, hold them for you again.",
    footer: "Aruma Lodge · Puerto Iguazú, Argentina",
  },
  pt: {
    subject: (c) => `Não conseguimos confirmar sua reserva — ${c}`,
    greeting: (n) => `Olá ${n},`,
    intro:
      "Não conseguimos identificar o pagamento da sua reserva no Aruma Lodge, então liberamos as datas em vez de mantê-las sem confirmação.",
    labels: { code: "Código", unit: "Acomodação", checkIn: "Check-in", checkOut: "Check-out" },
    cta: "Fale conosco pelo WhatsApp",
    outro:
      "Se você já fez a transferência, ou acha que houve um erro da nossa parte, responda este e-mail ou fale conosco pelo WhatsApp: vamos verificar e, se as datas ainda estiverem livres, reservamos novamente para você.",
    footer: "Aruma Lodge · Puerto Iguazú, Argentina",
  },
};

export function buildReleaseEmail(input: ReleaseEmailInput): BuiltEmail {
  const locale: EmailLocale = (["es", "en", "pt"] as const).includes(input.locale)
    ? input.locale
    : "es";
  const t = RELEASE_COPY[locale];

  const rows: [string, string][] = [
    [t.labels.code, esc(input.code)],
    [t.labels.unit, esc(input.unitName)],
    [t.labels.checkIn, fmtDate(input.checkIn, locale)],
    [t.labels.checkOut, fmtDate(input.checkOut, locale)],
  ];

  const rowsHtml = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 0;color:#6b665d;font-size:14px">${k}</td>` +
        `<td style="padding:8px 0;text-align:right;color:#23362B;font-size:14px;font-weight:600">${v}</td></tr>`,
    )
    .join("");

  const html = `<!doctype html><html><body style="margin:0;background:#F8F5F0;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
  <h1 style="font-size:22px;color:#23362B;margin:0 0 4px">Aruma Lodge</h1>
  <p style="font-size:15px;color:#23362B;margin:18px 0 4px">${t.greeting(esc(input.firstName))}</p>
  <p style="font-size:15px;color:#5b5347;line-height:1.6;margin:0 0 22px">${t.intro}</p>
  <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #ece5d8;border-radius:8px;padding:8px 18px">
    ${rowsHtml}
  </table>
  <p style="font-size:13px;color:#6b665d;line-height:1.6;margin:22px 0 18px">${t.outro}</p>
  <div style="text-align:center;margin:26px 0">
    <a href="${input.whatsappUrl}" style="display:inline-block;background:#A04B2A;color:#F8F5F0;text-decoration:none;font-size:13px;letter-spacing:.06em;text-transform:uppercase;padding:14px 28px;border-radius:4px">${t.cta}</a>
  </div>
  <p style="font-size:12px;color:#9a9388;border-top:1px solid #ece5d8;padding-top:16px;margin:0">${t.footer}</p>
</div>
</body></html>`;

  const textRows = rows.map(([k, v]) => `${k}: ${v}`).join("\n");
  const text = `${t.greeting(input.firstName)}\n\n${t.intro}\n\n${textRows}\n\n${t.outro}\n\n${t.cta}: ${input.whatsappUrl}\n${t.footer}`;

  return { subject: t.subject(input.code), html, text };
}
```

- [ ] **Step 4: Run the template test**

Run: `pnpm vitest run tests/reservation/email-template.test.ts`

Expected: PASS.

- [ ] **Step 5: Write the failing sender test**

En `tests/reservation/email-guest.test.ts`, agregar el import de `sendReleaseEmail` y:

```ts
describe("sendReleaseEmail", () => {
  const ROW_FULL = { ...ROW, id: "r1", unit_id: "tatu", last_name: "Pérez", phone: "+549..." };

  it("envía al huésped en su idioma", async () => {
    // @ts-expect-error fila parcial: sendReleaseEmail solo lee estos campos
    await sendReleaseEmail(ROW_FULL);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0].to).toBe("juan@test.com");
    expect(send.mock.calls[0][0].subject).toContain("ARM-2026-AB12");
  });

  it("no deduplica por columna: la transición a released ya es única", async () => {
    // @ts-expect-error fila parcial
    await sendReleaseEmail(ROW_FULL);
    expect(markConfirmationEmailSent).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 6: Run test to verify it fails**

Run: `pnpm vitest run tests/reservation/email-guest.test.ts`

Expected: FAIL — `sendReleaseEmail` no está exportado.

- [ ] **Step 7: Implementar el envío**

En `lib/reservation/email/guest.ts`, agregar los imports y la función:

```ts
import type { ReservationRow } from "@/lib/reservation/reservations.server";
import { buildConfirmationEmail, buildReleaseEmail, type EmailLocale } from "./guest-templates";
import { waLink } from "@/lib/contact";
```

```ts
/**
 * Avisa al huésped que liberamos sus fechas.
 *
 * Recibe la fila que el call site ya tiene: sin consulta extra. No lleva
 * deduplicación propia porque la transición de estado a "released" ocurre
 * una sola vez.
 */
export async function sendReleaseEmail(row: ReservationRow): Promise<void> {
  const locale = normLocale(row.locale);
  const { subject, html, text } = buildReleaseEmail({
    code: row.code,
    unitName: row.unit_name,
    firstName: row.first_name,
    checkIn: row.check_in,
    checkOut: row.check_out,
    locale,
    whatsappUrl: waLink(`Hola, escribo por la reserva ${row.code}`),
  });
  await sendEmail({ to: row.email, subject, html, text });
}
```

> `lib/contact.ts` es el único lugar donde vive el número de WhatsApp. `waLink(msg)`
> arma el link con el mensaje prellenado: el huésped abre el chat con el código
> de reserva ya escrito, sin tener que explicarlo.

- [ ] **Step 8: Enganchar en el panel admin**

En `app/api/admin/reservations/[id]/route.ts`, agregar al import de la línea 5:

```ts
import { sendConfirmationEmailOnce, sendReleaseEmail } from "@/lib/reservation/email/guest";
```

Y la rama `else` (líneas 36-39) pasa a:

```ts
    } else {
      await deleteEvent(r.unit_id as UnitId, r.calendar_event_id);
      await setReservationStatus(id, "released");
      await sendReleaseEmail(r);
    }
```

- [ ] **Step 9: Cubrir el call site**

En `tests/admin/actions.test.ts`, agregar `sendReleaseEmail` al mock:

```ts
const sendReleaseEmail = vi.fn();
vi.mock("@/lib/reservation/email/guest", () => ({
  sendConfirmationEmailOnce: (...a: unknown[]) => sendConfirmationEmailOnce(...a),
  sendReleaseEmail: (...a: unknown[]) => sendReleaseEmail(...a),
}));
```

El `beforeEach` del archivo ya deja `getReservationById` devolviendo una fila
`transfer`/`pending`. Extenderla con los campos que `sendReleaseEmail` lee:

```ts
  getReservationById.mockResolvedValue({
    id: "abc", unit_id: "tatu", calendar_event_id: "evt-1",
    payment_method: "transfer", status: "pending", code: "ARM-2026-AB12",
    unit_name: "Casa Tatú", first_name: "Juan", email: "juan@test.com",
    check_in: "2026-07-02", check_out: "2026-07-05", locale: "es",
  });
```

Y reemplazar el test `release → deleteEvent + status released` (líneas 56-61) por:

```ts
  it("release → deleteEvent + status released + aviso al huésped", async () => {
    const res = await POST(post("release"), ctx);
    expect(res.status).toBe(200);
    expect(deleteEvent).toHaveBeenCalledWith("tatu", "evt-1");
    expect(setReservationStatus).toHaveBeenCalledWith("abc", "released");
    expect(sendReleaseEmail).toHaveBeenCalledOnce();
    expect(sendReleaseEmail.mock.calls[0][0].code).toBe("ARM-2026-AB12");
  });

  it("confirm no dispara el aviso de liberación", async () => {
    await POST(post("confirm"), ctx);
    expect(sendReleaseEmail).not.toHaveBeenCalled();
  });
```

- [ ] **Step 10: Verificar**

Run: `pnpm test && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 11: Commit**

```bash
git add lib/reservation/email app/api/admin tests
git commit -F - <<'EOF'
feat(email): avisar al huesped cuando se libera su fecha

Hasta ahora el release del panel borraba el evento en silencio y el huesped
no se enteraba. Tono deliberadamente no acusatorio: puede haber pagado bien
y haber fallado la conciliacion, asi que ofrece salida por WhatsApp.
EOF
```

---

### Task 5: Aviso al dueño por reserva nueva

**Files:**
- Create: `aruma-web/lib/reservation/email/admin.ts`
- Test: `aruma-web/tests/reservation/email-admin.test.ts`
- Modify: `aruma-web/app/api/reservations/transfer/route.ts:146`
- Modify: `aruma-web/app/api/payments/route.ts:202`
- Modify: `aruma-web/app/api/webhooks/mercadopago/route.ts:113`
- Modify: `aruma-web/tests/reservation/transfer-route.test.ts`
- Modify: `aruma-web/tests/reservation/payments-route.test.ts`
- Modify: `aruma-web/tests/reservation/webhook-route.test.ts`

**Interfaces:**
- Consumes: `sendEmail` de `./client`.
- Produces:
  ```ts
  export type AdminNewReservationInput = {
    code: string; unitName: string;
    firstName: string; lastName: string; email: string; phone: string;
    checkIn: string; checkOut: string; nights: number; guests: number; total: number;
    paymentMethod: "card" | "transfer";
  };
  export async function notifyAdminNewReservation(i: AdminNewReservationInput): Promise<void>;
  ```

**Dónde NO va:** en la rama idempotente del webhook (`if (existing)`, línea 72). Esa rama se re-ejecuta en cada reintento de Mercado Pago; poner el aviso ahí duplicaría el email en cada retry. La confirmación al huésped sí va ahí porque tiene dedup por columna; este aviso no la tiene.

- [ ] **Step 1: Write the failing test**

Create `aruma-web/tests/reservation/email-admin.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const sendEmail = vi.fn();
vi.mock("@/lib/reservation/email/client", () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
}));

import { notifyAdminNewReservation } from "@/lib/reservation/email/admin";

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/reservation/email-admin.test.ts`

Expected: FAIL — no resuelve `@/lib/reservation/email/admin`.

- [ ] **Step 3: Write the implementation**

Create `aruma-web/lib/reservation/email/admin.ts`:

```ts
import { sendEmail } from "./client";
import { esc, money } from "./format";

export type AdminNewReservationInput = {
  code: string;
  unitName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  total: number;
  paymentMethod: "card" | "transfer";
};

/**
 * Emails operativos al dueño. Español siempre, sin i18n y sin branding: se
 * leen desde el teléfono para decidir si hay que hacer algo, no para admirarlos.
 */

function adminTo(): string | null {
  const to = process.env.ARUMA_ADMIN_EMAIL;
  if (!to) {
    console.warn("[email] ARUMA_ADMIN_EMAIL ausente; no se envía aviso al dueño");
    return null;
  }
  return to;
}

function rowsToHtml(rows: [string, string][]): string {
  return rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#666">${k}</td>` +
        `<td style="padding:4px 0"><strong>${esc(v)}</strong></td></tr>`,
    )
    .join("");
}

export async function notifyAdminNewReservation(i: AdminNewReservationInput): Promise<void> {
  const to = adminTo();
  if (!to) return;

  const isTransfer = i.paymentMethod === "transfer";
  const subject = isTransfer
    ? `[Revisar comprobante] ${i.code} — ${i.unitName}`
    : `Reserva confirmada ${i.code} — ${i.unitName}`;

  const headline = isTransfer
    ? "Reserva por transferencia, pendiente de revisión del comprobante."
    : "Reserva pagada con tarjeta. Ya está confirmada y agendada.";

  const panelUrl = `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/admin/reservas`;

  const rows: [string, string][] = [
    ["Código", i.code],
    ["Alojamiento", i.unitName],
    ["Check-in", i.checkIn],
    ["Check-out", i.checkOut],
    ["Noches", String(i.nights)],
    ["Huéspedes", String(i.guests)],
    ["Total", money(i.total)],
    ["Huésped", `${i.firstName} ${i.lastName}`],
    ["Email", i.email],
    ["Teléfono", i.phone || "—"],
  ];

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222">
  <p>${headline}</p>
  <table style="border-collapse:collapse">${rowsToHtml(rows)}</table>
  <p style="margin-top:18px"><a href="${panelUrl}">Abrir el panel de reservas</a></p>
</div>`;

  const text = `${headline}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nPanel: ${panelUrl}`;

  await sendEmail({ to, subject, html, text });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/reservation/email-admin.test.ts`

Expected: PASS, 4 tests.

- [ ] **Step 5: Enganchar en la ruta de transferencia**

En `app/api/reservations/transfer/route.ts`, agregar el import:

```ts
import { notifyAdminNewReservation } from "@/lib/reservation/email/admin";
```

Y antes del `return` de la línea 148, después del bloque que inserta en Supabase:

```ts
  await notifyAdminNewReservation({
    code, unitName: unit.name, firstName, lastName, email, phone,
    checkIn, checkOut, nights, guests, total, paymentMethod: "transfer",
  });

  return NextResponse.json({ status: "pending", code });
```

- [ ] **Step 6: Enganchar en la ruta de pagos**

En `app/api/payments/route.ts`, agregar el mismo import. Después de la línea que llama a `sendConfirmationEmailOnce(code)` en la rama `approved`:

```ts
    await sendConfirmationEmailOnce(code);
    await notifyAdminNewReservation({
      code, unitName: unit.name,
      firstName: firstName as string, lastName: lastName as string,
      email: email as string, phone: phoneStr,
      checkIn, checkOut, nights, guests: guests as number, total,
      paymentMethod: "card",
    });
```

- [ ] **Step 7: Enganchar en el webhook (solo la rama nueva)**

En `app/api/webhooks/mercadopago/route.ts`, agregar el mismo import. Después de la línea 113 (`await sendConfirmationEmailOnce(code);`), que está en la rama que **crea** el evento:

```ts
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
```

**No** agregarlo en la rama `if (existing)` de la línea 72.

- [ ] **Step 8: Mockear el módulo en los tests de rutas**

En `tests/reservation/transfer-route.test.ts`, `tests/reservation/payments-route.test.ts` y `tests/reservation/webhook-route.test.ts`, agregar:

```ts
const notifyAdminNewReservation = vi.fn();
vi.mock("@/lib/reservation/email/admin", () => ({
  notifyAdminNewReservation: (...a: unknown[]) => notifyAdminNewReservation(...a),
  alertAdminPaymentWithoutSlot: vi.fn(),
}));
```

En `webhook-route.test.ts`, agregar además `notifyAdminNewReservation.mockReset()`
al `beforeEach` (junto a los otros `mockReset`), y estos dos tests que fijan la
decisión de diseño:

```ts
  it("approved nuevo → avisa al dueño", async () => {
    getPayment.mockResolvedValue(APPROVED_PAYMENT);
    findBookingEventByCode.mockResolvedValue(null);
    isRangeAvailable.mockResolvedValue(true);
    createBookingEvent.mockResolvedValue({ eventId: "evt-1" });
    await POST(req("pay-1", "req-1", true));
    expect(notifyAdminNewReservation).toHaveBeenCalledOnce();
    expect(notifyAdminNewReservation.mock.calls[0][0]).toMatchObject({
      code: "ARM-2026-AB12",
      paymentMethod: "card",
    });
  });

  it("rama idempotente: NO vuelve a avisar al dueño en un reintento de MP", async () => {
    getPayment.mockResolvedValue(APPROVED_PAYMENT);
    findBookingEventByCode.mockResolvedValue({ eventId: "evt-existing" });
    await POST(req("pay-1", "req-1", true));
    // La confirmación al huésped sí sale: deduplica por columna. Este aviso no.
    expect(sendConfirmationEmailOnce).toHaveBeenCalledWith("ARM-2026-AB12");
    expect(notifyAdminNewReservation).not.toHaveBeenCalled();
  });
```

- [ ] **Step 9: Verificar**

Run: `pnpm test && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add lib/reservation/email/admin.ts tests app/api
git commit -F - <<'EOF'
feat(email): avisar al dueno por cada reserva nueva

Transferencia pide revisar el comprobante, tarjeta solo informa. Hasta ahora
el dueno solo se enteraba entrando al panel.

No va en la rama idempotente del webhook: se reejecuta en cada reintento de
MP y duplicaria el aviso, que no tiene dedup por columna.
EOF
```

---

### Task 6: Alerta crítica — pago aprobado sin fechas disponibles

`app/api/webhooks/mercadopago/route.ts:88` hoy solo hace `console.error`. Es dinero cobrado sin reserva, y nadie se entera.

**Files:**
- Modify: `aruma-web/lib/reservation/email/admin.ts`
- Modify: `aruma-web/tests/reservation/email-admin.test.ts`
- Modify: `aruma-web/app/api/webhooks/mercadopago/route.ts:88-91`
- Modify: `aruma-web/tests/reservation/webhook-route.test.ts`

**Interfaces:**
- Consumes: `sendEmail`, `adminTo`, `rowsToHtml` (Task 5, mismo módulo).
- Produces:
  ```ts
  export type AdminCriticalAlertInput = {
    code: string; paymentId: string; unitName: string;
    checkIn: string; checkOut: string;
    firstName: string; lastName: string; email: string; phone: string; total: number;
  };
  export async function alertAdminPaymentWithoutSlot(i: AdminCriticalAlertInput): Promise<void>;
  ```

- [ ] **Step 1: Write the failing test**

En `tests/reservation/email-admin.test.ts`, agregar el import de `alertAdminPaymentWithoutSlot` y:

```ts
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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/reservation/email-admin.test.ts`

Expected: FAIL — `alertAdminPaymentWithoutSlot` no está exportado.

- [ ] **Step 3: Write the implementation**

En `lib/reservation/email/admin.ts`, agregar al final:

```ts
export type AdminCriticalAlertInput = {
  code: string;
  paymentId: string;
  unitName: string;
  checkIn: string;
  checkOut: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  total: number;
};

/**
 * Pago aprobado sobre fechas que ya estaban ocupadas: plata cobrada sin
 * reserva. Deliberadamente SIN deduplicación — que llegue dos veces es
 * molesto, que no llegue cuesta dinero.
 */
export async function alertAdminPaymentWithoutSlot(i: AdminCriticalAlertInput): Promise<void> {
  const to = adminTo();
  if (!to) return;

  const subject = `[URGENTE] Pago aprobado sin fechas disponibles — ${i.code}`;

  const rows: [string, string][] = [
    ["Pago (MP)", i.paymentId],
    ["Código", i.code],
    ["Alojamiento", i.unitName],
    ["Check-in", i.checkIn],
    ["Check-out", i.checkOut],
    ["Total cobrado", money(i.total)],
    ["Huésped", `${i.firstName} ${i.lastName}`],
    ["Email", i.email],
    ["Teléfono", i.phone || "—"],
  ];

  const headline =
    "Mercado Pago aprobó un pago, pero las fechas ya estaban ocupadas: " +
    "el cobro se hizo y NO hay reserva ni evento en el calendario.";
  const salidas =
    "Hay dos salidas: <strong>reembolsar</strong> el pago desde el panel de " +
    "Mercado Pago, o <strong>reubicar</strong> al huésped en otra unidad o " +
    "fecha y cargar la reserva a mano. Contactalo cuanto antes.";

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222">
  <p style="font-size:16px"><strong>${headline}</strong></p>
  <table style="border-collapse:collapse">${rowsToHtml(rows)}</table>
  <p style="margin-top:18px">${salidas}</p>
</div>`;

  const text =
    `${headline}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n` +
    "Hay dos salidas: reembolsar el pago desde el panel de Mercado Pago, o " +
    "reubicar al huésped en otra unidad o fecha y cargar la reserva a mano.";

  await sendEmail({ to, subject, html, text });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/reservation/email-admin.test.ts`

Expected: PASS, 7 tests en total.

- [ ] **Step 5: Enganchar en el webhook**

En `app/api/webhooks/mercadopago/route.ts`, extender el import de `admin`:

```ts
import {
  notifyAdminNewReservation,
  alertAdminPaymentWithoutSlot,
} from "@/lib/reservation/email/admin";
```

Y reemplazar el bloque de las líneas 88-91:

```ts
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
```

El `console.error` **se mantiene**: el email puede fallar, y el log es la red de contención.

- [ ] **Step 6: Cubrir el call site**

En `tests/reservation/webhook-route.test.ts`, capturar el segundo mock (el de la
Task 5 lo dejaba como `vi.fn()` anónimo) y agregar su reset:

```ts
const notifyAdminNewReservation = vi.fn();
const alertAdminPaymentWithoutSlot = vi.fn();
vi.mock("@/lib/reservation/email/admin", () => ({
  notifyAdminNewReservation: (...a: unknown[]) => notifyAdminNewReservation(...a),
  alertAdminPaymentWithoutSlot: (...a: unknown[]) => alertAdminPaymentWithoutSlot(...a),
}));
```

Y el test del caso crítico:

```ts
  it("pago aprobado con fechas ocupadas → alerta crítica, sin crear evento", async () => {
    getPayment.mockResolvedValue(APPROVED_PAYMENT);
    findBookingEventByCode.mockResolvedValue(null);
    isRangeAvailable.mockResolvedValue(false);
    const res = await POST(req("pay-1", "req-1", true));
    expect(res.status).toBe(200);
    expect(createBookingEvent).not.toHaveBeenCalled();
    expect(alertAdminPaymentWithoutSlot).toHaveBeenCalledOnce();
    expect(alertAdminPaymentWithoutSlot.mock.calls[0][0]).toMatchObject({
      code: "ARM-2026-AB12",
      paymentId: "pay-1",
      email: "juan@test.com",
    });
  });
```

- [ ] **Step 7: Verificar**

Run: `pnpm test && npx tsc --noEmit`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add lib/reservation/email/admin.ts app/api/webhooks tests
git commit -F - <<'EOF'
feat(email): alerta critica por pago aprobado sin fechas disponibles

El caso del webhook que solo hacia console.error: plata cobrada sin reserva
y nadie se entera. El mail trae payment_id y contacto del huesped para
actuar sin abrir otra herramienta.

Sin deduplicacion, a proposito: que llegue dos veces es molesto, que no
llegue cuesta dinero. El console.error se mantiene como red de contencion.
EOF
```

---

### Task 7: Configuración — env vars, docs y pasos manuales

**Files:**
- Modify: `aruma-web/.env.example`
- Modify: `aruma-web/.env.local` (local, no versionado)
- Modify: `aruma-web/README.md`

**Interfaces:**
- Consumes: los nombres de env var usados en Tasks 1-6.
- Produces: nada de código.

- [ ] **Step 1: Actualizar `.env.example`**

Reemplazar el bloque de Resend por:

```
# Resend — emails transaccionales. NO commitear el valor real.
# Panel: https://resend.com → API Keys.
RESEND_API_KEY=
# Remitente. DEBE ser un dominio verificado en Resend: un gmail.com NO funciona,
# Resend no puede firmar un dominio que no es nuestro.
ARUMA_EMAIL_FROM=Aruma Lodge <reservas@arumalodgeiguazu.com>
# A dónde van las respuestas del huésped (no hay buzón propio en el dominio).
ARUMA_EMAIL_REPLY_TO=arumalodge.iguazu@gmail.com
# Casilla del negocio para los avisos operativos. NO es ADMIN_EMAILS, que es
# la allowlist de login del panel.
ARUMA_ADMIN_EMAIL=arumalodge.iguazu@gmail.com
```

- [ ] **Step 2: Corregir el `from` inválido en `.env.local`**

`.env.local` hoy tiene `ARUMA_EMAIL_FROM=Aruma Lodge <arumalodge.iguazu@gmail.com>`, que Resend rechaza. Poner los tres valores del paso anterior.

- [ ] **Step 3: Actualizar `NEXT_PUBLIC_SITE_URL`**

En `.env.local` y en Netlify:

```
NEXT_PUBLIC_SITE_URL=https://arumalodgeiguazu.com
```

Se inlinea en el build: **exige redeploy**. Sin esto los emails mandan al huésped a `/mi-reserva` en el dominio viejo de `netlify.app`.

- [ ] **Step 4: Documentar en el README**

La sección "Email de confirmación (subsistema D)" (líneas 142-158) quedó
desactualizada: nombra archivos que ya no existen y describe un solo email.
Reemplazarla entera por:

```markdown
### Emails transaccionales (subsistema D) — ✅ resuelto

Cuatro emails sobre Resend, con el dominio propio `arumalodgeiguazu.com`
verificado (SPF + DKIM). Las respuestas del huésped van por `Reply-To` al Gmail
del lodge: no hay buzón propio en el dominio.

| Email | Destinatario | Dispara | Deduplicación |
|---|---|---|---|
| Confirmación (con `.ics`) | huésped, en su idioma | `/api/payments`, webhook de MP, confirm del panel | **exactly-once** por columna |
| Reserva nueva | dueño, español | `/api/reservations/transfer`, `/api/payments`, rama nueva del webhook | por transición de estado |
| `[URGENTE]` pago sin fechas | dueño, español | webhook, cuando el rango ya está ocupado | **ninguna, a propósito** |
| Fechas liberadas | huésped, en su idioma | release del panel | por transición de estado |

**Exactly-once (solo la confirmación):** `confirmation_email_sent_at` se marca
con un UPDATE condicional atómico (`markConfirmationEmailSent`); solo el llamado
que gana el flip envía.

**At-least-once deliberado (solo la alerta crítica):** que llegue dos veces es
molesto, que no llegue cuesta dinero. Cubre el caso de pago aprobado sobre
fechas ocupadas, que antes solo hacía `console.error`.

**El aviso de reserva nueva NO va en la rama idempotente del webhook:** esa rama
se re-ejecuta en cada reintento de Mercado Pago y duplicaría el email.

**Fail-soft:** `lib/reservation/email/client.ts` es el único módulo que habla con
Resend y **nunca lanza** — por eso ningún call site envuelve un envío en
`try/catch`. Un email que falla se loguea y se pierde, pero jamás rompe una reserva.

**Archivos:** `lib/reservation/email/client.ts` (transporte),
`email/guest.ts` + `email/guest-templates.ts` (huésped, i18n es/en/pt),
`email/admin.ts` (dueño, español plano), `lib/reservation/ics-build.ts` (adjunto).
`lib/reservation/ics.ts` es otra cosa: el parser de disponibilidad.
```

En la línea 89, la "Acción" del formulario de contacto todavía dice
"conectar a un endpoint real (email transaccional: Resend / SendGrid…)".
Dejarla como está: el form de contacto sigue sin conectar y no entra en este
alcance.

- [ ] **Step 5: MANUAL — verificar el dominio en Resend**

1. Entrar a https://resend.com → Domains → Add Domain
2. Cargar `arumalodgeiguazu.com` (**el dominio raíz**, no un subdominio)
3. Resend devuelve tres registros. Cargarlos en el panel DNS de **Hostinger**:

| Tipo | Nombre | Valor |
|---|---|---|
| MX | `send` | el host de feedback que da Resend, prioridad 10 |
| TXT | `send` | `v=spf1 include:amazonses.com ~all` |
| TXT | `resend._domainkey` | la clave pública DKIM que da Resend |

4. Agregar también DMARC:

| Tipo | Nombre | Valor |
|---|---|---|
| TXT | `_dmarc` | `v=DMARC1; p=none;` |

5. Esperar la verificación en el panel de Resend (minutos a un par de horas)

**El MX va en el subdominio `send`, no en la raíz.** Por eso esto no bloquea agregar más adelante un buzón real en `arumalodgeiguazu.com`.

- [ ] **Step 6: MANUAL — cargar las env vars en Netlify**

`RESEND_API_KEY`, `ARUMA_EMAIL_FROM`, `ARUMA_EMAIL_REPLY_TO`, `ARUMA_ADMIN_EMAIL`, y el `NEXT_PUBLIC_SITE_URL` corregido. Después de cargarlas, verificar que el total siga por debajo del límite de 4KB de Netlify — ya estábamos cerca.

Redeployar para que `NEXT_PUBLIC_SITE_URL` se inline.

- [ ] **Step 7: MANUAL — prueba de entregabilidad**

Con el dominio verificado y el deploy en verde:

1. Hacer una reserva por transferencia de punta a punta con una casilla propia.
2. Verificar que **llegan dos emails**: la confirmación pendiente al huésped y el aviso de "revisar comprobante" al dueño.
3. En el email recibido, abrir "Mostrar original" (Gmail) y confirmar que **SPF y DKIM dicen PASS**.
4. Confirmar que no cayó en spam. Un dominio recién estrenado suele empezar mal: si cae, mandar unos pocos emails más y marcarlos como "no es spam" antes de abrir el cobro.
5. Descargar el `.ics` adjunto y abrirlo en Google Calendar: debe crear un evento de día completo con las fechas correctas.
6. Desde el panel, liberar esa reserva y verificar que llega el email de fechas liberadas.

- [ ] **Step 8: Commit**

```bash
git add .env.example README.md
git commit -F - <<'EOF'
docs(email): env vars del bloque C y verificacion DNS

ARUMA_EMAIL_FROM apuntaba a un gmail, que Resend no puede firmar. Documenta
el remitente sobre el dominio propio, el reply-to y la casilla de avisos.
EOF
```

---

## Checklist de cierre

- [ ] `pnpm test && npx tsc --noEmit` en verde
- [ ] Dominio verificado en Resend (SPF, DKIM y DMARC cargados en Hostinger)
- [ ] Las 4 env vars nuevas/corregidas en Netlify, bajo el límite de 4KB
- [ ] `NEXT_PUBLIC_SITE_URL` en el dominio propio **y redeployado**
- [ ] Los 4 emails probados con envíos reales
- [ ] SPF y DKIM en PASS, y el mensaje fuera de spam
- [ ] El `.ics` abre bien en Google Calendar

**Sigue fuera de alcance:** abrir el cobro online (`NEXT_PUBLIC_BOOKING_MODE`). Este trabajo lo destraba, pero esa decisión se toma recién con emails reales llegando bien.
