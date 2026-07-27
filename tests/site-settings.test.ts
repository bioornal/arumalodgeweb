import { describe, it, expect } from "vitest";
import {
  DEFAULT_SITE_SETTINGS,
  isBookingMode,
  parseSiteSettingsInput,
  rowToSiteSettings,
  siteSettingsToRow,
} from "@/lib/site-settings";

describe("DEFAULT_SITE_SETTINGS", () => {
  it("arranca cerrado: el default es whatsapp, nunca online", () => {
    expect(DEFAULT_SITE_SETTINGS.bookingMode).toBe("whatsapp");
  });
});

describe("isBookingMode", () => {
  it("acepta solo los dos modos válidos", () => {
    expect(isBookingMode("whatsapp")).toBe(true);
    expect(isBookingMode("online")).toBe(true);
  });

  it("rechaza cualquier otra cosa", () => {
    for (const v of ["", "ONLINE", "wa", null, undefined, 1, {}]) {
      expect(isBookingMode(v)).toBe(false);
    }
  });
});

describe("rowToSiteSettings", () => {
  it("mapea una fila válida", () => {
    expect(rowToSiteSettings({ booking_mode: "online" })).toEqual({
      bookingMode: "online",
      testUnitEnabled: false,
    });
  });

  it("cae al default si la columna falta o trae basura", () => {
    expect(rowToSiteSettings({}).bookingMode).toBe("whatsapp");
    expect(rowToSiteSettings({ booking_mode: null }).bookingMode).toBe("whatsapp");
    expect(rowToSiteSettings({ booking_mode: "cualquiera" }).bookingMode).toBe("whatsapp");
  });
});

describe("siteSettingsToRow", () => {
  it("es el inverso de rowToSiteSettings", () => {
    const s = { bookingMode: "online", testUnitEnabled: false } as const;
    expect(rowToSiteSettings(siteSettingsToRow(s))).toEqual(s);
  });
});

describe("parseSiteSettingsInput", () => {
  it("acepta los modos válidos y limpia espacios", () => {
    expect(parseSiteSettingsInput({ booking_mode: " online " })).toEqual({
      ok: true,
      value: { bookingMode: "online", testUnitEnabled: false },
    });
  });

  it("rechaza un modo inválido con mensaje legible", () => {
    const r = parseSiteSettingsInput({ booking_mode: "apagado" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/modo/i);
  });
});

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
