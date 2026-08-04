import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  pathname: "/",
  active: "",
  replace: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "es",
}));

vi.mock("@/lib/i18n/navigation", () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...rest}>{children}</a>,
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/lib/hooks/useSectionSpy", () => ({
  useSectionSpy: () => mocks.active,
}));

import { SiteNav } from "@/components/layout/SiteNav";

function scrollearA(y: number) {
  act(() => {
    Object.defineProperty(window, "scrollY", { value: y, writable: true, configurable: true });
    window.dispatchEvent(new Event("scroll"));
  });
}

beforeEach(() => {
  mocks.pathname = "/";
  mocks.active = "";
  scrollearA(0);
});

describe("SiteNav — estado publicado por data-attribute", () => {
  it("en Home sin scroll: alta, transparente y con scrub habilitado", () => {
    const { container } = render(<SiteNav />);
    const nav = container.querySelector("[data-nav]")!;
    expect(nav.getAttribute("data-nav-compact")).toBe("false");
    expect(nav.getAttribute("data-nav-scrub")).toBe("true");
    expect(nav.getAttribute("data-nav-open")).toBe("false");
  });

  it("en Home tras pasar los 60px: compacta", () => {
    const { container } = render(<SiteNav />);
    scrollearA(120);
    expect(container.querySelector("[data-nav]")!.getAttribute("data-nav-compact")).toBe("true");
  });

  it("en una interna nace compacta y sin scrub, aunque no haya scroll", () => {
    mocks.pathname = "/tarifas";
    const { container } = render(<SiteNav />);
    const nav = container.querySelector("[data-nav]")!;
    expect(nav.getAttribute("data-nav-compact")).toBe("true");
    expect(nav.getAttribute("data-nav-scrub")).toBe("false");
    // En una interna los links de sección apuntan a "/#seccion", no "#seccion":
    // sin el "/" navegarían dentro de /tarifas en vez de volver a Home.
    const primerLink = container.querySelector("[data-nav-link]")!;
    expect(primerLink.getAttribute("href")).toBe("/#marca");
  });

  it("abrir el drawer publica data-nav-open sin volver compacta la barra", () => {
    const { container } = render(<SiteNav />);
    fireEvent.click(screen.getByLabelText("Abrir menú"));
    const nav = container.querySelector("[data-nav]")!;
    expect(nav.getAttribute("data-nav-open")).toBe("true");
    // Alta pero sólida: el alto lo gobierna --nav-p, que sigue en 0.
    expect(nav.getAttribute("data-nav-compact")).toBe("false");
  });
});

describe("SiteNav — layout con el logo al centro", () => {
  it("la fila es una grilla de tres pistas con las laterales iguales", () => {
    const { container } = render(<SiteNav />);
    const fila = container.querySelector("[data-nav-row]") as HTMLElement;
    expect(fila.className).toContain("grid-cols-[1fr_auto_1fr]");
    // Grid en todos los breakpoints: el centro (el logo) siempre existe.
    expect(fila.className).not.toContain("justify-between");
    expect(fila.className).not.toContain("lg:grid-cols");
    expect(fila.className).not.toMatch(/:grid-cols/);
  });

  it("la fila ocupa el ancho completo, sin contenedor de 1320px", () => {
    const { container } = render(<SiteNav />);
    const fila = container.querySelector("[data-nav-row]") as HTMLElement;
    // El padding es px-5/md:px-10 fijos hasta lg, y de ahí un clamp fluido
    // que rampea a 64px — ver comentario junto a data-nav-row.
    expect(fila.className).toContain("lg:px-[clamp(16px,calc(11.54vw-102px),64px)]");
    expect(fila.className).not.toContain("max-w-[1320px]");
  });

  it("la fila tiene exactamente tres hijos: izquierda, logo, derecha", () => {
    const { container } = render(<SiteNav />);
    const fila = container.querySelector("[data-nav-row]") as HTMLElement;
    expect(fila.children).toHaveLength(3);
    expect(fila.children[1].querySelector("[data-nav-logo]")).not.toBeNull();
  });

  it("el alto no sale de padding vertical: lo pone el CSS sobre la fila", () => {
    const { container } = render(<SiteNav />);
    const fila = container.querySelector("[data-nav-row]") as HTMLElement;
    // El prefijo de un breakpoint es ":" (ej. "md:py-4"), no un espacio: sin el
    // "|:" en la alternativa, un py- responsive se cuela por debajo de la guarda.
    expect(fila.className).not.toMatch(/(^|\s|:)py-/);
  });

  it("el CTA conserva el radio de botón de Aruma, no la píldora del sitio hermano", () => {
    const { container } = render(<SiteNav />);
    const cta = container.querySelector('a[href="/reservas"]') as HTMLElement;
    expect(cta.className).toContain("rounded-[2px]");
    expect(cta.className).not.toContain("rounded-full");
  });
});

describe("SiteNav — crossfade del logo", () => {
  it("renderiza dos copias del mismo PNG, cruzadas por opacidad desde el CSS", () => {
    const { container } = render(<SiteNav />);
    const carbon = container.querySelector("[data-nav-logo-carbon]") as HTMLImageElement;
    const marfil = container.querySelector("[data-nav-logo-marfil]") as HTMLImageElement;
    expect(carbon).not.toBeNull();
    expect(marfil).not.toBeNull();
    expect(carbon.getAttribute("src")).toBe(marfil.getAttribute("src"));
  });

  it("ya no usa el filtro condicional brightness-0 invert", () => {
    const { container } = render(<SiteNav />);
    const carbon = container.querySelector("[data-nav-logo-carbon]") as HTMLImageElement;
    expect(carbon.className).not.toContain("brightness-0");
    expect(carbon.className).not.toContain("invert");
  });

  it("el nombre accesible lo da el enlace, no los img decorativos", () => {
    const { container } = render(<SiteNav />);
    expect(screen.getByLabelText("Aruma Lodge")).toBeInTheDocument();
    const imgs = container.querySelectorAll("[data-nav-logo] img");
    // Guarda de cardinalidad: sin esto, si el atributo se renombra el
    // querySelectorAll da una NodeList vacía y el for de abajo no aserta nada.
    expect(imgs).toHaveLength(2);
    for (const img of imgs) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img.getAttribute("aria-hidden")).toBe("true");
    }
  });
});

describe("SiteNav — la tinta la decide el CSS, no React", () => {
  it("los links publican data-nav-link y data-active", () => {
    mocks.active = "galeria";
    const { container } = render(<SiteNav />);
    const links = container.querySelectorAll("[data-nav-link]");
    // 5 secciones × 2 (desktop + drawer mobile)
    expect(links).toHaveLength(10);
    const activos = [...links].filter((l) => l.getAttribute("data-active") === "true");
    expect(activos).toHaveLength(2);
  });

  it("ningún link trae clases de color condicionales", () => {
    mocks.active = "galeria";
    const { container } = render(<SiteNav />);
    const links = container.querySelectorAll("[data-nav-link]");
    // Guarda de cardinalidad: sin esto, si el atributo se renombra el
    // querySelectorAll da una NodeList vacía y el for de abajo no aserta nada.
    expect(links).toHaveLength(10);
    for (const link of links) {
      for (const clase of ["text-white", "text-carbon", "text-terracota", "opacity-"]) {
        expect(link.className).not.toContain(clase);
      }
    }
  });

  it("la hamburguesa publica data-nav-burger y sus rayas no traen color", () => {
    const { container } = render(<SiteNav />);
    const burger = container.querySelector("[data-nav-burger]") as HTMLElement;
    expect(burger).not.toBeNull();
    const rayas = burger.querySelectorAll("span");
    expect(rayas).toHaveLength(3);
    for (const raya of rayas) {
      expect(raya.className).not.toContain("bg-white");
      expect(raya.className).not.toContain("bg-carbon");
    }
  });

  it("usa las píldoras de idioma en la barra y el switcher claro en el drawer", () => {
    const { container } = render(<SiteNav />);
    const nav = container.querySelector("[data-nav]") as HTMLElement;
    const fila = nav.querySelector("[data-nav-row]") as HTMLElement;
    // Las píldoras van en la fila fija ([data-nav-row]), no en cualquier
    // parte: si el orden [row, drawer] se invirtiera este assert lo detecta.
    expect(fila.querySelector("[data-nav-pills]")).not.toBeNull();
    // El drawer es el otro hijo directo de <nav>. Usa el switcher "light",
    // que se distingue de "pills" porque separa los idiomas con "·" en vez
    // de agruparlos en un pill de fondo — sin este assert, un swap de las
    // dos variantes seguiría dejando pasar el test.
    const drawer = nav.children[1] as HTMLElement;
    expect(drawer.querySelector("[data-nav-pills]")).toBeNull();
    expect(drawer.textContent).toContain("·");
  });
});
