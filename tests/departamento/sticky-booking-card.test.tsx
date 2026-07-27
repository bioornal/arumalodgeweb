import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import type { Unit } from "@/lib/units";

// next-intl necesita un provider; para este test alcanza con devolver la clave.
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "es",
}));

vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...rest}>{children}</a>,
}));

const getAvailability = vi.fn();
vi.mock("@/lib/reservation/availability", () => ({
  getAvailability: (...args: unknown[]) => getAvailability(...args),
}));

import { StickyBookingCard } from "@/components/departamento/StickyBookingCard";

const UNIT: Unit = {
  slug: "irupe",
  name: "Cabaña Irupé",
  price: 130000,
  specs: { guests: 5, bedrooms: 2, baths: 1, area: 65 },
};

// "Hoy" fijo para que el calendario abra en septiembre 2026 y las fechas del
// test caigan en el mes visible.
const HOY = new Date(2026, 8, 1); // 1 sep 2026
const OCUPADO = new Date(2026, 8, 15);
const LIBRE = new Date(2026, 8, 16);

beforeEach(() => {
  vi.setSystemTime(HOY);
  getAvailability.mockResolvedValue({ disabledDates: [OCUPADO], source: "google-calendar" });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function renderYAbrirCalendario() {
  render(<StickyBookingCard unit={UNIT} price={130000} bookingMode="whatsapp" />);
  await waitFor(() => expect(getAvailability).toHaveBeenCalled());
  const llegada = screen
    .getAllByRole("button")
    .find((b) => /arrival|llegada/i.test(b.textContent ?? ""));
  fireEvent.click(llegada!);
  await screen.findByRole("grid");
}

function celdaDelDia(n: number): HTMLElement | undefined {
  return screen.getAllByRole("gridcell").find((c) => c.textContent?.trim() === String(n));
}

describe("StickyBookingCard — calendario de llegada", () => {
  it("marca las noches ocupadas con la clase de tachado", async () => {
    await renderYAbrirCalendario();
    const ocupada = celdaDelDia(OCUPADO.getDate());
    expect(ocupada).toBeDefined();
    expect(ocupada!.className).toContain("rdp-aruma-ocupado");
  });

  it("NO marca como ocupado un día libre", async () => {
    await renderYAbrirCalendario();
    const libre = celdaDelDia(LIBRE.getDate());
    expect(libre).toBeDefined();
    expect(libre!.className).not.toContain("rdp-aruma-ocupado");
  });

  it("NO marca como ocupado un día pasado: el tachado significa 'reservado', no 'viejo'", async () => {
    getAvailability.mockResolvedValue({ disabledDates: [], source: "google-calendar" });
    await renderYAbrirCalendario();
    // Retrocede a agosto, que está entero en el pasado respecto de HOY.
    fireEvent.click(screen.getByRole("button", { name: /previous|anterior/i }));
    const pasado = celdaDelDia(20);
    expect(pasado).toBeDefined();
    expect(pasado!.className).not.toContain("rdp-aruma-ocupado");
  });
});
