import { esc, money } from "./format";
import { CHECK_IN, CHECK_OUT } from "@/lib/site";

export type EmailLocale = "es" | "en" | "pt";

export type ConfirmationEmailInput = {
  code: string;
  unitName: string;
  firstName: string;
  checkIn: string;  // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  nights: number;
  guests: number;
  total: number;
  locale: EmailLocale;
  miReservaUrl: string;
  whatsappUrl: string;
};

export type BuiltEmail = { subject: string; html: string; text: string };

const LOCALE_TAG: Record<EmailLocale, string> = { es: "es-AR", en: "en-US", pt: "pt-BR" };

/**
 * Paleta compartida por las plantillas de email. Cada valor hexadecimal vive
 * en este único lugar; el resto del archivo lo referencia por nombre para
 * que un cambio de paleta no requiera tocar más de una línea.
 */
const COLOR_PAGE = "#EFEAE1"; // fondo detrás de la tarjeta (le da borde sin dibujarlo)
const COLOR_CARD = "#FFFFFF"; // fondo del bloque de contenido
const COLOR_BAND = "#F8F5F0"; // marfil: franja del logo y del pie
const COLOR_INK = "#23362B"; // verde profundo: franja de estado y titulares
const COLOR_INTRO = "#5b5347"; // texto de introducción
const COLOR_MUTED = "#6b665d"; // etiquetas y texto secundario
const COLOR_FAINT = "#9a9388"; // pie de página
const COLOR_BORDER = "#ece5d8"; // separadores
const COLOR_ACCENT = "#A04B2A"; // terracota: botón y código de reserva
const COLOR_SAGE = "#9DBF9E"; // verde claro: sobre el verde profundo

/**
 * Familias tipográficas. El sitio usa Cormorant Garamond + Manrope, pero los
 * clientes de email no cargan webfonts de forma confiable (Outlook y Gmail las
 * ignoran o las bloquean), así que se usan familias instaladas en todos los
 * sistemas: Georgia es la serif ubicua más cercana al display de la marca.
 */
const FONT_SERIF = "Georgia,'Times New Roman',Times,serif";
const FONT_SANS = "Arial,Helvetica,sans-serif";

/**
 * Imágenes alojadas en Cloudinary (las mismas del sitio).
 *
 * `f_png`/`f_jpg` explícitos, NO `f_auto`: la negociación de formato de
 * Cloudinary depende del header Accept, y los proxies de imagen de los
 * clientes de email no lo mandan de forma confiable — `f_auto` puede terminar
 * sirviendo WebP, que Outlook de escritorio no sabe dibujar.
 *
 * Ambas imágenes son DECORATIVAS: todo dato que el huésped necesita viaja como
 * texto. Gmail y Outlook bloquean imágenes por defecto hasta que el usuario las
 * habilita, así que el email tiene que leerse completo sin ninguna de las dos.
 */
const LOGO_URL =
  "https://res.cloudinary.com/djtvjkcu6/image/upload/f_png,q_auto,w_320/v1783166702/ArumaLodge/ALARGADA_vs5bwo.png";
const HERO_URL =
  "https://res.cloudinary.com/djtvjkcu6/image/upload/c_fill,g_auto,w_1120,h_400,q_auto,f_jpg/v1781879164/ArumaLodge/Hero_bgsjtf.png";

/** Ancho de la tarjeta. Debajo de 600px ningún cliente mete scroll horizontal. */
const CARD_W = 560;

type Copy = {
  subject: (code: string) => string;
  badge: string;
  greeting: (name: string) => string;
  intro: string;
  labels: { code: string; unit: string; checkIn: string; checkOut: string; nights: string; guests: string; total: string };
  from: string;
  until: string;
  cta: string;
  icsNote: string;
  whatsappCta: string;
  outro: string;
  footer: string;
};

const COPY: Record<EmailLocale, Copy> = {
  es: {
    subject: (c) => `Reserva confirmada — ${c}`,
    badge: "Reserva confirmada",
    greeting: (n) => `Hola ${n},`,
    intro: "Tu lugar en Aruma Lodge ya está reservado. Te contamos todo lo que necesitás para tu llegada.",
    labels: { code: "Código", unit: "Alojamiento", checkIn: "Check-in", checkOut: "Check-out", nights: "Noches", guests: "Huéspedes", total: "Total" },
    from: "desde las",
    until: "hasta las",
    cta: "Ver mi reserva",
    icsNote: "Adjuntamos la reserva como archivo de calendario: abrilo y quedan las fechas agendadas.",
    whatsappCta: "Escribinos por WhatsApp",
    outro: "Ante cualquier consulta, respondé este correo o escribinos por WhatsApp.",
    footer: "Aruma Lodge · Puerto Iguazú, Misiones, Argentina",
  },
  en: {
    subject: (c) => `Booking confirmed — ${c}`,
    badge: "Booking confirmed",
    greeting: (n) => `Hi ${n},`,
    intro: "Your place at Aruma Lodge is booked. Here is everything you need for your arrival.",
    labels: { code: "Code", unit: "Accommodation", checkIn: "Check-in", checkOut: "Check-out", nights: "Nights", guests: "Guests", total: "Total" },
    from: "from",
    until: "until",
    cta: "View my booking",
    icsNote: "We attached the booking as a calendar file: open it and the dates are saved.",
    whatsappCta: "Message us on WhatsApp",
    outro: "If you have any questions, reply to this email or message us on WhatsApp.",
    footer: "Aruma Lodge · Puerto Iguazú, Misiones, Argentina",
  },
  pt: {
    subject: (c) => `Reserva confirmada — ${c}`,
    badge: "Reserva confirmada",
    greeting: (n) => `Olá ${n},`,
    intro: "Seu lugar no Aruma Lodge está reservado. Aqui está tudo o que você precisa para a sua chegada.",
    labels: { code: "Código", unit: "Acomodação", checkIn: "Check-in", checkOut: "Check-out", nights: "Noites", guests: "Hóspedes", total: "Total" },
    from: "a partir das",
    until: "até as",
    cta: "Ver minha reserva",
    icsNote: "Anexamos a reserva como arquivo de calendário: abra e as datas ficam agendadas.",
    whatsappCta: "Fale conosco pelo WhatsApp",
    outro: "Em caso de dúvidas, responda este e-mail ou fale conosco pelo WhatsApp.",
    footer: "Aruma Lodge · Puerto Iguazú, Misiones, Argentina",
  },
};

function fmtDate(iso: string, locale: EmailLocale): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    day: "numeric", month: "long", year: "numeric",
  }).format(new Date(y, m - 1, d));
}

/**
 * Esqueleto del email, en tablas y no en divs a propósito: Outlook de escritorio
 * renderiza con el motor de Word, que ignora `max-width`. Un div centrado se
 * estira a todo el ancho de la ventana ahí; una tabla con `width` fijo no.
 *
 * `hero` es opcional: la confirmación la lleva (es una buena noticia y la foto
 * suma), la liberación de fechas no (sería tono equivocado).
 */
function renderShell(opts: {
  badge: string;
  badgeSub?: string;
  hero: boolean;
  body: string;
  footer: string;
}): string {
  const heroRow = opts.hero
    ? `<tr><td style="padding:0;font-size:0;line-height:0">
        <img src="${HERO_URL}" width="${CARD_W}" alt="" style="display:block;width:100%;max-width:${CARD_W}px;height:auto;border:0" />
      </td></tr>`
    : "";

  const badgeSub = opts.badgeSub
    ? `<div style="font-family:${FONT_SANS};font-size:15px;letter-spacing:.18em;color:${COLOR_SAGE};margin:8px 0 0">${opts.badgeSub}</div>`
    : "";

  return `<!doctype html>
<html lang="es">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Aruma Lodge</title></head>
<body style="margin:0;padding:0;background:${COLOR_PAGE};-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR_PAGE}">
  <tr>
    <td align="center" style="padding:28px 12px">
      <table role="presentation" width="${CARD_W}" cellpadding="0" cellspacing="0" border="0" style="width:${CARD_W}px;max-width:100%;border-collapse:collapse">

        <tr>
          <td align="center" style="background:${COLOR_BAND};padding:26px 24px 22px">
            <img src="${LOGO_URL}" width="150" alt="Aruma Lodge" style="display:block;border:0;height:auto" />
          </td>
        </tr>

        ${heroRow}

        <tr>
          <td align="center" style="background:${COLOR_INK};padding:22px 24px">
            <div style="font-family:${FONT_SERIF};font-size:21px;color:${COLOR_BAND};letter-spacing:.02em">${opts.badge}</div>
            ${badgeSub}
          </td>
        </tr>

        <tr>
          <td style="background:${COLOR_CARD};padding:32px 30px 28px">
            ${opts.body}
          </td>
        </tr>

        <tr>
          <td align="center" style="background:${COLOR_BAND};padding:20px 24px;border-top:1px solid ${COLOR_BORDER}">
            <div style="font-family:${FONT_SANS};font-size:12px;color:${COLOR_FAINT};line-height:1.7">${opts.footer}</div>
          </td>
        </tr>

      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

/**
 * Bloque de estadía: las dos fechas que importan, una al lado de la otra, con
 * su horario. Es lo primero que el huésped busca al reabrir el mail, así que va
 * arriba y con más peso visual que el resto del detalle.
 */
function renderStay(opts: {
  checkInLabel: string; checkOutLabel: string;
  checkInDate: string; checkOutDate: string;
  fromLabel: string; untilLabel: string;
}): string {
  const cell = (label: string, date: string, time: string) =>
    `<td width="50%" style="padding:16px 14px;vertical-align:top">
      <div style="font-family:${FONT_SANS};font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:${COLOR_MUTED}">${label}</div>
      <div style="font-family:${FONT_SERIF};font-size:18px;color:${COLOR_INK};margin:6px 0 3px;line-height:1.3">${date}</div>
      <div style="font-family:${FONT_SANS};font-size:12px;color:${COLOR_MUTED}">${time}</div>
    </td>`;

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid ${COLOR_BORDER};border-radius:8px;background:${COLOR_BAND};margin:0 0 22px">
    <tr>
      ${cell(opts.checkInLabel, opts.checkInDate, `${opts.fromLabel} ${CHECK_IN}`)}
      ${cell(opts.checkOutLabel, opts.checkOutDate, `${opts.untilLabel} ${CHECK_OUT}`)}
    </tr>
  </table>`;
}

/** Filas de detalle [etiqueta, valor]. La última puede destacarse (el total). */
function renderRows(rows: [string, string][], emphasizeLast = false): string {
  const last = rows.length - 1;
  const html = rows
    .map(([k, v], i) => {
      const strong = emphasizeLast && i === last;
      const border = i === last ? "none" : `1px solid ${COLOR_BORDER}`;
      return `<tr>
        <td style="padding:11px 0;border-bottom:${border};font-family:${FONT_SANS};font-size:13px;color:${COLOR_MUTED}">${k}</td>
        <td align="right" style="padding:11px 0;border-bottom:${border};font-family:${strong ? FONT_SERIF : FONT_SANS};font-size:${strong ? "20px" : "13px"};color:${COLOR_INK};font-weight:${strong ? "400" : "600"}">${v}</td>
      </tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 0 24px">${html}</table>`;
}

/**
 * Botón CTA. Va como tabla y con el padding sobre el `<a>`: Outlook ignora el
 * padding de un `<a>` suelto y el botón queda como texto plano subrayado.
 */
function renderCta(url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 22px">
    <tr>
      <td align="center" style="background:${COLOR_ACCENT};border-radius:4px">
        <a href="${url}" style="display:inline-block;padding:14px 32px;font-family:${FONT_SANS};font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:${COLOR_BAND};text-decoration:none">${label}</a>
      </td>
    </tr>
  </table>`;
}

function renderGreeting(greeting: string, intro: string): string {
  return `<div style="font-family:${FONT_SERIF};font-size:23px;color:${COLOR_INK};margin:0 0 10px">${greeting}</div>
    <p style="font-family:${FONT_SANS};font-size:14px;color:${COLOR_INTRO};line-height:1.7;margin:0 0 24px">${intro}</p>`;
}

export function buildConfirmationEmail(input: ConfirmationEmailInput): BuiltEmail {
  const locale: EmailLocale = (["es", "en", "pt"] as const).includes(input.locale)
    ? input.locale
    : "es";
  const t = COPY[locale];
  const name = esc(input.firstName);
  const unit = esc(input.unitName);
  const code = esc(input.code);
  const ci = fmtDate(input.checkIn, locale);
  const co = fmtDate(input.checkOut, locale);
  const tot = money(input.total);

  const rows: [string, string][] = [
    [t.labels.unit, unit],
    [t.labels.nights, String(input.nights)],
    [t.labels.guests, String(input.guests)],
    [t.labels.total, tot],
  ];

  const body = `${renderGreeting(t.greeting(name), t.intro)}
    ${renderStay({
      checkInLabel: t.labels.checkIn, checkOutLabel: t.labels.checkOut,
      checkInDate: ci, checkOutDate: co,
      fromLabel: t.from, untilLabel: t.until,
    })}
    ${renderRows(rows, true)}
    ${renderCta(input.miReservaUrl, t.cta)}
    <p style="font-family:${FONT_SANS};font-size:12px;color:${COLOR_MUTED};line-height:1.7;margin:0 0 18px;text-align:center">${t.icsNote}</p>
    <p style="font-family:${FONT_SANS};font-size:13px;color:${COLOR_MUTED};line-height:1.7;margin:0;border-top:1px solid ${COLOR_BORDER};padding-top:18px">
      ${t.outro}<br />
      <a href="${input.whatsappUrl}" style="color:${COLOR_ACCENT};text-decoration:none;font-weight:600">${t.whatsappCta} →</a>
    </p>`;

  const html = renderShell({
    badge: t.badge,
    badgeSub: code,
    hero: true,
    body,
    footer: t.footer,
  });

  const textRows = [
    [t.labels.code, input.code],
    [t.labels.unit, input.unitName],
    [t.labels.checkIn, `${ci} (${t.from} ${CHECK_IN})`],
    [t.labels.checkOut, `${co} (${t.until} ${CHECK_OUT})`],
    [t.labels.nights, String(input.nights)],
    [t.labels.guests, String(input.guests)],
    [t.labels.total, tot],
  ]
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");

  const text = `${t.badge.toUpperCase()}\n\n${t.greeting(input.firstName)}\n\n${t.intro}\n\n${textRows}\n\n${t.cta}: ${input.miReservaUrl}\n\n${t.icsNote}\n\n${t.outro}\n${t.whatsappCta}: ${input.whatsappUrl}\n\n${t.footer}`;

  return { subject: t.subject(input.code), html, text };
}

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
  badge: string;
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
    badge: "Fechas liberadas",
    greeting: (n) => `Hola ${n},`,
    intro:
      "No logramos identificar el pago de tu reserva en Aruma Lodge, así que liberamos las fechas para no retenerlas sin confirmar.",
    labels: { code: "Código", unit: "Alojamiento", checkIn: "Check-in", checkOut: "Check-out" },
    cta: "Escribinos por WhatsApp",
    outro:
      "Si ya hiciste la transferencia o creés que hubo un error de nuestra parte, respondé este correo o escribinos por WhatsApp: lo revisamos y, si las fechas siguen libres, te las reservamos de nuevo.",
    footer: "Aruma Lodge · Puerto Iguazú, Misiones, Argentina",
  },
  en: {
    subject: (c) => `We could not confirm your booking — ${c}`,
    badge: "Dates released",
    greeting: (n) => `Hi ${n},`,
    intro:
      "We could not identify the payment for your booking at Aruma Lodge, so we released the dates rather than hold them unconfirmed.",
    labels: { code: "Code", unit: "Accommodation", checkIn: "Check-in", checkOut: "Check-out" },
    cta: "Message us on WhatsApp",
    outro:
      "If you already sent the transfer, or you think something went wrong on our end, reply to this email or message us on WhatsApp: we will look into it and, if the dates are still open, hold them for you again.",
    footer: "Aruma Lodge · Puerto Iguazú, Misiones, Argentina",
  },
  pt: {
    subject: (c) => `Não conseguimos confirmar sua reserva — ${c}`,
    badge: "Datas liberadas",
    greeting: (n) => `Olá ${n},`,
    intro:
      "Não conseguimos identificar o pagamento da sua reserva no Aruma Lodge, então liberamos as datas em vez de mantê-las sem confirmação.",
    labels: { code: "Código", unit: "Acomodação", checkIn: "Check-in", checkOut: "Check-out" },
    cta: "Fale conosco pelo WhatsApp",
    outro:
      "Se você já fez a transferência, ou acha que houve um erro da nossa parte, responda este e-mail ou fale conosco pelo WhatsApp: vamos verificar e, se as datas ainda estiverem livres, reservamos novamente para você.",
    footer: "Aruma Lodge · Puerto Iguazú, Misiones, Argentina",
  },
};

export function buildReleaseEmail(input: ReleaseEmailInput): BuiltEmail {
  const locale: EmailLocale = (["es", "en", "pt"] as const).includes(input.locale)
    ? input.locale
    : "es";
  const t = RELEASE_COPY[locale];

  const rows: [string, string][] = [
    [t.labels.unit, esc(input.unitName)],
    [t.labels.checkIn, fmtDate(input.checkIn, locale)],
    [t.labels.checkOut, fmtDate(input.checkOut, locale)],
  ];

  const body = `${renderGreeting(t.greeting(esc(input.firstName)), t.intro)}
    ${renderRows(rows)}
    <p style="font-family:${FONT_SANS};font-size:13px;color:${COLOR_MUTED};line-height:1.7;margin:0 0 22px">${t.outro}</p>
    ${renderCta(input.whatsappUrl, t.cta)}`;

  // Sin foto: es una mala noticia y una imagen de portada sería el tono equivocado.
  const html = renderShell({
    badge: t.badge,
    badgeSub: esc(input.code),
    hero: false,
    body,
    footer: t.footer,
  });

  const textRows = [
    [t.labels.code, input.code],
    [t.labels.unit, input.unitName],
    [t.labels.checkIn, fmtDate(input.checkIn, locale)],
    [t.labels.checkOut, fmtDate(input.checkOut, locale)],
  ]
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");

  const text = `${t.greeting(input.firstName)}\n\n${t.intro}\n\n${textRows}\n\n${t.outro}\n\n${t.cta}: ${input.whatsappUrl}\n${t.footer}`;

  return { subject: t.subject(input.code), html, text };
}
