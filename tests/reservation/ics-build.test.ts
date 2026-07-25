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
