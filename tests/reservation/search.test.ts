import { describe, it, expect } from "vitest";
import { parseRateQuery, parseCheckoutQuery, buildTarifasUrl, buildCheckoutUrl } from "@/lib/reservation/search";

describe("parseRateQuery", () => {
  it("acepta fechas válidas y guests en [1,6]", () => {
    expect(parseRateQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "4" }))
      .toEqual({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: 4 });
    expect(parseRateQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "6" }))
      .toEqual({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: 6 });
  });
  it("rechaza formato de fecha inválido", () => {
    expect(parseRateQuery({ checkIn: "02-07-2026", checkOut: "2026-07-05", guests: "2" })).toBeNull();
  });
  it("rechaza checkOut <= checkIn", () => {
    expect(parseRateQuery({ checkIn: "2026-07-05", checkOut: "2026-07-05", guests: "2" })).toBeNull();
    expect(parseRateQuery({ checkIn: "2026-07-06", checkOut: "2026-07-05", guests: "2" })).toBeNull();
  });
  it("rechaza guests fuera de rango o no entero", () => {
    expect(parseRateQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "0" })).toBeNull();
    expect(parseRateQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "7" })).toBeNull();
    expect(parseRateQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "8" })).toBeNull();
    expect(parseRateQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "9" })).toBeNull();
    expect(parseRateQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "2.5" })).toBeNull();
    expect(parseRateQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: undefined })).toBeNull();
  });
});

describe("parseCheckoutQuery", () => {
  it("requiere además una unidad válida", () => {
    expect(parseCheckoutQuery({ unit: "irupe", checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "4" }))
      .toEqual({ unitId: "irupe", checkIn: "2026-07-02", checkOut: "2026-07-05", guests: 4 });
    expect(parseCheckoutQuery({ unit: "xxx", checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "4" })).toBeNull();
    expect(parseCheckoutQuery({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: "4" })).toBeNull();
  });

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
});

describe("builders", () => {
  it("buildTarifasUrl arma la query", () => {
    expect(buildTarifasUrl({ checkIn: "2026-07-02", checkOut: "2026-07-05", guests: 4 }))
      .toBe("/tarifas?checkIn=2026-07-02&checkOut=2026-07-05&guests=4");
  });
  it("buildCheckoutUrl incluye la unidad", () => {
    expect(buildCheckoutUrl({ unitId: "amambay", checkIn: "2026-07-02", checkOut: "2026-07-05", guests: 3 }))
      .toBe("/reservas?unit=amambay&checkIn=2026-07-02&checkOut=2026-07-05&guests=3");
  });
});
