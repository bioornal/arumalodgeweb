import { describe, it, expect } from "vitest";
import {
  grossUp,
  methodRates,
  methodTotal,
  transferSavings,
  priceBreakdown,
} from "@/lib/reservation/method-pricing";
import type { RateSettings } from "@/lib/reservation/rate-settings";

const SETTINGS: RateSettings = {
  nightly: { yvyra: 200000, amambay: 200000, irupe: 130000 },
  cleaningFee: 30000,
  baseGuests: 4,
  extraGuestFee: 0,
  cardFeePct: 7.7,
  transferFeePct: 5,
};

describe("grossUp", () => {
  it("neto ÷ (1 − pct) redondeado HACIA ARRIBA a $100", () => {
    // 130000 / 0.923 = 140845.07… → 140900
    expect(grossUp(130000, 7.7)).toBe(140900);
    // 130000 / 0.95 = 136842.1… → 136900
    expect(grossUp(130000, 5)).toBe(136900);
  });

  it("pct 0 = identidad (redondeada a $100 hacia arriba solo si hace falta)", () => {
    expect(grossUp(130000, 0)).toBe(130000);
    expect(grossUp(130050, 0)).toBe(130100);
  });

  it("neto 0 o negativo → 0", () => {
    expect(grossUp(0, 7.7)).toBe(0);
    expect(grossUp(-5, 7.7)).toBe(0);
  });

  it("el redondeo nunca deja el neto por debajo del objetivo", () => {
    for (const net of [1000, 30000, 130000, 200000, 999999]) {
      for (const pct of [5, 6.29, 7.61, 7.7, 10]) {
        const charged = grossUp(net, pct);
        const received = charged * (1 - pct / 100);
        expect(received).toBeGreaterThanOrEqual(net);
      }
    }
  });
});

describe("methodRates", () => {
  it("card usa cardFeePct en la noche", () => {
    const r = methodRates(SETTINGS, "card");
    expect(r.nightly.irupe).toBe(140900);
  });

  it("transfer usa transferFeePct", () => {
    const r = methodRates(SETTINGS, "transfer");
    expect(r.nightly.irupe).toBe(136900);
  });

  // La misma tasa de limpieza aparecía en $32.600 con tarjeta y $31.600 con
  // transferencia: el huésped comparaba las pestañas y veía dos precios para el
  // mismo servicio, sin explicación. Ahora es el neto configurado, siempre.
  it("la limpieza NO se grossea: mismo valor en los dos métodos", () => {
    expect(methodRates(SETTINGS, "card").cleaningFee).toBe(30000);
    expect(methodRates(SETTINGS, "transfer").cleaningFee).toBe(30000);
  });
});

describe("methodTotal", () => {
  it("total = nightly grosseada × noches + limpieza sin grossear", () => {
    // card, irupe, 3 noches: 140900*3 + 30000 = 452700
    expect(methodTotal(SETTINGS, "card", "irupe", 3)).toBe(452700);
    // transfer: 136900*3 + 30000 = 440700
    expect(methodTotal(SETTINGS, "transfer", "irupe", 3)).toBe(440700);
  });

  it("el desglose que se muestra suma exactamente el total (modelo lineal)", () => {
    for (const method of ["card", "transfer"] as const) {
      for (const nights of [1, 2, 3, 7]) {
        const r = methodRates(SETTINGS, method);
        expect(r.nightly.irupe * nights + r.cleaningFee).toBe(
          methodTotal(SETTINGS, method, "irupe", nights),
        );
      }
    }
  });

  it("0 noches → 0", () => {
    expect(methodTotal(SETTINGS, "card", "irupe", 0)).toBe(0);
  });
});

describe("priceBreakdown", () => {
  it("las dos pestañas muestran el MISMO precio de lista", () => {
    const card = priceBreakdown(SETTINGS, "card", "irupe", 3);
    const tr = priceBreakdown(SETTINGS, "transfer", "irupe", 3);
    expect(tr.nightly).toBe(card.nightly);
    expect(tr.cleaningFee).toBe(card.cleaningFee);
    expect(tr.listTotal).toBe(card.listTotal);
  });

  it("la única diferencia es el descuento, y cierra la cuenta", () => {
    const card = priceBreakdown(SETTINGS, "card", "irupe", 3);
    const tr = priceBreakdown(SETTINGS, "transfer", "irupe", 3);
    expect(card.discount).toBe(0);
    expect(tr.discount).toBe(transferSavings(SETTINGS, "irupe", 3));
    expect(tr.listTotal - tr.discount).toBe(tr.total);
  });

  // Si `total` divergiera de methodTotal, el huésped vería un importe y el
  // servidor cobraría otro.
  it("el total mostrado es el que recalculan las rutas de cobro", () => {
    for (const method of ["card", "transfer"] as const) {
      for (const nights of [1, 3, 5]) {
        expect(priceBreakdown(SETTINGS, method, "irupe", nights).total).toBe(
          methodTotal(SETTINGS, method, "irupe", nights),
        );
      }
    }
  });
});

describe("transferSavings", () => {
  it("ahorro = totalCard − totalTransfer, positivo con card > transfer", () => {
    expect(transferSavings(SETTINGS, "irupe", 3)).toBe(452700 - 440700);
  });

  it("nunca negativo aunque los pct estén invertidos", () => {
    const inverted = { ...SETTINGS, cardFeePct: 2, transferFeePct: 9 };
    expect(transferSavings(inverted, "irupe", 3)).toBe(0);
  });
});

describe("aislamiento del catálogo público", () => {
  it("methodRates devuelve exactamente las 3 unidades reales", () => {
    const rates = methodRates(SETTINGS, "card");
    expect(Object.keys(rates.nightly).sort()).toEqual(["amambay", "irupe", "yvyra"]);
  });
});
