import { describe, it, expect } from "vitest";
import {
  TEST_UNIT_ID,
  TEST_UNIT_TOTAL,
  TEST_UNIT,
  isTestUnit,
  resolveUnit,
  checkoutTotal,
  checkoutSavings,
  allowsTestUnit,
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

describe("allowsTestUnit", () => {
  it("una unidad real con el flag prendido no salta el corte", () => {
    expect(allowsTestUnit("yvyra", true)).toBe(false);
  });

  it("la unidad de prueba con el flag prendido salta el corte", () => {
    expect(allowsTestUnit(TEST_UNIT_ID, true)).toBe(true);
  });

  it("la unidad de prueba con el flag apagado NO salta el corte", () => {
    expect(allowsTestUnit(TEST_UNIT_ID, false)).toBe(false);
  });

  it("sin unidad pedida, aunque el flag esté prendido, no salta el corte", () => {
    expect(allowsTestUnit(undefined, true)).toBe(false);
  });

  it("un array (query param duplicado, ?unit=prueba&unit=yvyra) no salta el corte", () => {
    expect(allowsTestUnit([TEST_UNIT_ID, "yvyra"], true)).toBe(false);
  });
});
