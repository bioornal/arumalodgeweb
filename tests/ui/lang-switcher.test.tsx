import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  locale: "en",
  replace: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => mocks.locale,
}));

vi.mock("@/lib/i18n/navigation", () => ({
  usePathname: () => "/tarifas",
  useRouter: () => ({ replace: mocks.replace }),
}));

import { LangSwitcher } from "@/components/ui/LangSwitcher";

beforeEach(() => {
  mocks.locale = "en";
  mocks.replace.mockClear();
});

describe("LangSwitcher — variante pills", () => {
  it("marca como activo el locale actual y solo ese", () => {
    render(<LangSwitcher variant="pills" />);
    const pills = screen.getAllByRole("button");
    expect(pills).toHaveLength(3);
    const activos = pills.filter((p) => p.getAttribute("data-active") === "true");
    expect(activos).toHaveLength(1);
    expect(activos[0]).toHaveTextContent("en");
  });

  it("expone el contrato de data-attributes que colorea globals.css", () => {
    const { container } = render(<LangSwitcher variant="pills" />);
    expect(container.querySelector("[data-nav-pills]")).not.toBeNull();
    expect(container.querySelectorAll("[data-nav-pill]")).toHaveLength(3);
  });

  it("no decide colores en el componente: los interpola el CSS sobre --nav-ink", () => {
    const { container } = render(<LangSwitcher variant="pills" />);
    const marcado = container.innerHTML;
    for (const clase of ["text-carbon", "text-marfil", "text-bronce", "text-lago"]) {
      expect(marcado).not.toContain(clase);
    }
  });

  it("cambia de idioma manteniendo la ruta", () => {
    const { container } = render(<LangSwitcher variant="pills" />);
    const pt = [...container.querySelectorAll("[data-nav-pill]")].find(
      (b) => b.textContent?.trim() === "pt",
    )!;
    fireEvent.click(pt);
    expect(mocks.replace).toHaveBeenCalledWith("/tarifas", { locale: "pt" });
  });
});

describe("LangSwitcher — variantes existentes intactas", () => {
  it("light sigue usando separadores y clases de color", () => {
    const { container } = render(<LangSwitcher variant="light" />);
    expect(container.querySelector("[data-nav-pills]")).toBeNull();
    expect(container.textContent).toContain("·");
  });

  it("dark sigue renderizando los tres idiomas", () => {
    render(<LangSwitcher variant="dark" />);
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });
});
