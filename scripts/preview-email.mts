/**
 * Renderiza los emails al huésped a archivos HTML para mirarlos en el navegador.
 * No forma parte del build ni del deploy: es una herramienta de revisión visual.
 *
 *   pnpm exec vite-node scripts/preview-email.mts [carpeta-destino]
 *
 * Sin argumento escribe en .preview-emails/ (gitignorada).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  buildConfirmationEmail,
  buildReleaseEmail,
} from "../lib/reservation/email/guest-templates";

const outDir = process.argv[2] ?? ".preview-emails";
mkdirSync(outDir, { recursive: true });

const confirmacion = buildConfirmationEmail({
  code: "ARM-2026-PP2P",
  unitName: "Yvyrá",
  firstName: "Christian",
  checkIn: "2027-08-07",
  checkOut: "2027-08-10",
  nights: 3,
  guests: 2,
  total: 650100,
  locale: "es",
  miReservaUrl: "https://arumalodgeiguazu.com/es/mi-reserva?code=ARM-2026-PP2P",
  whatsappUrl: "https://wa.me/5493757652002",
});

const liberacion = buildReleaseEmail({
  code: "ARM-2026-PP2P",
  unitName: "Yvyrá",
  firstName: "Christian",
  checkIn: "2027-08-07",
  checkOut: "2027-08-10",
  locale: "es",
  whatsappUrl: "https://wa.me/5493757652002",
});

for (const [nombre, mail] of [
  ["confirmacion", confirmacion],
  ["liberacion", liberacion],
] as const) {
  writeFileSync(join(outDir, `${nombre}.html`), mail.html, "utf8");
  writeFileSync(join(outDir, `${nombre}.txt`), `Asunto: ${mail.subject}\n\n${mail.text}`, "utf8");
  console.log(`${nombre}: ${mail.html.length} bytes html · asunto "${mail.subject}"`);
}
