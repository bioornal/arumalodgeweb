import { describe, it, expect } from "vitest";
import { buildConfirmationEmail, buildReleaseEmail } from "@/lib/reservation/email/guest-templates";
import { CHECK_IN, CHECK_OUT } from "@/lib/site";

const base = {
  code: "ARM-2026-AB12",
  unitName: "Casa Tatú",
  firstName: "Juan",
  checkIn: "2026-07-02",
  checkOut: "2026-07-05",
  nights: 3,
  guests: 4,
  total: 480000,
  miReservaUrl: "https://aruma.test/es/mi-reserva?code=ARM-2026-AB12",
  whatsappUrl: "https://wa.me/5493757652002?text=hola",
} as const;

describe("buildConfirmationEmail", () => {
  it("genera subject/html/text para los 3 locales", () => {
    for (const locale of ["es", "en", "pt"] as const) {
      const out = buildConfirmationEmail({ ...base, locale });
      expect(out.subject).toContain("ARM-2026-AB12");
      expect(out.html).toContain("ARM-2026-AB12");
      expect(out.text).toContain("ARM-2026-AB12");
    }
  });

  it("incluye total, unidad y la URL a mi-reserva en el cuerpo", () => {
    const out = buildConfirmationEmail({ ...base, locale: "es" });
    expect(out.html).toContain("Casa Tatú");
    expect(out.html).toContain(base.miReservaUrl);
    expect(out.html).toContain("480.000"); // formato es-AR
    expect(out.text).toContain(base.miReservaUrl);
  });

  it("locale inválido cae a es", () => {
    // @ts-expect-error probamos un locale fuera del union
    const out = buildConfirmationEmail({ ...base, locale: "fr" });
    const es = buildConfirmationEmail({ ...base, locale: "es" });
    expect(out.subject).toBe(es.subject);
  });

  it("escapa HTML en campos del huésped (anti-inyección)", () => {
    const out = buildConfirmationEmail({
      ...base, locale: "es", firstName: "<script>x</script>", unitName: "<b>u</b>",
    });
    expect(out.html).not.toContain("<script>x</script>");
    expect(out.html).not.toContain("<b>u</b>");
    expect(out.html).toContain("&lt;script&gt;");
  });

  // El texto invitaba a escribir por WhatsApp pero no había ningún link que
  // tocar: el huésped leía la invitación y no tenía a dónde ir.
  it("el WhatsApp del texto es clickeable", () => {
    const out = buildConfirmationEmail({ ...base, locale: "es" });
    expect(out.html).toContain(`href="${base.whatsappUrl}"`);
    expect(out.text).toContain(base.whatsappUrl);
  });

  it("dice los horarios de check-in y check-out", () => {
    const out = buildConfirmationEmail({ ...base, locale: "es" });
    for (const body of [out.html, out.text]) {
      expect(body).toContain(CHECK_IN);
      expect(body).toContain(CHECK_OUT);
    }
  });

  // Gmail y Outlook bloquean imágenes por defecto. Todo dato que el huésped
  // necesita tiene que viajar como texto, nunca dentro de una imagen.
  it("sobrevive con las imágenes bloqueadas: los datos van como texto", () => {
    const out = buildConfirmationEmail({ ...base, locale: "es" });
    const sinImagenes = out.html.replace(/<img[^>]*>/g, "");
    expect(sinImagenes).toContain("ARM-2026-AB12");
    expect(sinImagenes).toContain("Casa Tatú");
    expect(sinImagenes).toContain("480.000");
    expect(sinImagenes).toContain("Reserva confirmada");
  });

  // Outlook de escritorio renderiza con el motor de Word, que ignora max-width:
  // un div centrado se estira a toda la ventana. El ancho va en una tabla.
  it("maqueta con tablas de ancho fijo, no divs con max-width", () => {
    const out = buildConfirmationEmail({ ...base, locale: "es" });
    expect(out.html).toContain('width="560"');
  });
});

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
    expect(buildReleaseEmail({ ...INPUT, locale: "pt" }).subject.toLowerCase()).toContain("não");
  });
});
