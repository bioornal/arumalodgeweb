import { describe, it, expect, vi, beforeEach } from "vitest";

const saveTestUnitEnabled = vi.fn();
const saveSiteSettings = vi.fn();
vi.mock("@/lib/site-settings.server", () => ({
  saveTestUnitEnabled: (...a: unknown[]) => saveTestUnitEnabled(...a),
  saveSiteSettings: (...a: unknown[]) => saveSiteSettings(...a),
}));

// La action llama a revalidatePath por cada locale; fuera de un request de Next
// eso explota. Lo neutralizamos: lo que importa acá es la persistencia.
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (...a: unknown[]) => revalidatePath(...a),
}));

import { saveTestUnit } from "@/app/admin/configuracion/actions";

beforeEach(() => {
  vi.clearAllMocks();
  saveTestUnitEnabled.mockResolvedValue(undefined);
});

describe("saveTestUnit", () => {
  it("prende el flag cuando el form manda '1'", async () => {
    const fd = new FormData();
    fd.set("test_unit_enabled", "1");
    const res = await saveTestUnit(undefined, fd);
    expect(res).toEqual({ ok: true });
    expect(saveTestUnitEnabled).toHaveBeenCalledWith(true);
  });

  it("apaga el flag con cualquier otro valor", async () => {
    const fd = new FormData();
    fd.set("test_unit_enabled", "0");
    await saveTestUnit(undefined, fd);
    expect(saveTestUnitEnabled).toHaveBeenCalledWith(false);
  });

  it("campo ausente → apaga (nunca prende por accidente)", async () => {
    const fd = new FormData();
    await saveTestUnit(undefined, fd);
    expect(saveTestUnitEnabled).toHaveBeenCalledWith(false);
  });

  it("si Supabase falla devuelve error, no ok", async () => {
    saveTestUnitEnabled.mockRejectedValueOnce(new Error("boom"));
    const fd = new FormData();
    fd.set("test_unit_enabled", "1");
    const res = await saveTestUnit(undefined, fd);
    expect(res?.ok).toBeUndefined();
    expect(res?.error).toBeTruthy();
  });

  it("valor truthy pero no '1' exacto (\"true\") → apaga: la comparación es estricta, no una lectura de truthiness", async () => {
    const fd = new FormData();
    fd.set("test_unit_enabled", "true");
    await saveTestUnit(undefined, fd);
    expect(saveTestUnitEnabled).toHaveBeenCalledWith(false);
  });
});
