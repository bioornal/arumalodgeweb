# Navbar con la estructura de La Casa del Lago — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la barra de navegación de Aruma tenga la misma arquitectura que la de La Casa del Lago —dos `@property` registradas, scrub continuo por `scroll-timeline`, tinta interpolada por `color-mix()`, ancho completo, píldoras de idioma— pero con el logo en el centro geométrico del viewport.

**Architecture:** Todo el aspecto de la barra se deriva de dos custom properties registradas en `app/globals.css` (`--nav-p` = encogido, `--nav-ink` = solidez). React deja de decidir colores y solo publica estado por `data-attribute` sobre el `<nav>`. El layout pasa de `flex justify-between` sobre `max-w-[1320px]` a una grilla `1fr_auto_1fr` de ancho completo, que es lo único que centra el logo de verdad.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS v4 (`@theme` en `app/globals.css`), next-intl, vitest + @testing-library/react + jsdom.

**Spec:** `docs/superpowers/specs/2026-07-30-navbar-estructura-casa-del-lago-design.md`

**Referencia:** el original está en `../la-casa-del-lago-web/components/layout/SiteNav.tsx` y `../la-casa-del-lago-web/app/globals.css` (líneas 66–178). Es un repo hermano, solo de lectura — **no** se modifica nada ahí.

## Global Constraints

- **Repo:** todo el trabajo ocurre en `aruma-web/`, que es su propio repo git (`github.com/bioornal/arumalodgeweb`), commiteando directo en `main`. El repo padre `ArumaLodge/` tiene una copia vieja de estos archivos; **no se toca ni se pushea**.
- **Gestor de paquetes:** `pnpm`, nunca `npm` ni `npx`.
- **Idioma del código:** comentarios en español, como el resto del repo. Comentar el *porqué*, no el *qué*.
- **Paleta:** solo colores que existen en el `@theme` de `app/globals.css`. Aruma **no tiene** `--color-lago` ni `--color-atardecer`. El marfil de Aruma es `#f8f5f0` y el carbón es `#1d1d1d` (distintos de los de La Casa del Lago: no copiar los valores literales del original).
- **Radio de botón:** el CTA conserva `rounded-[2px]`, no la píldora `rounded-full` del original.
- **Archivos tocados:** solo `app/globals.css`, `components/ui/LangSwitcher.tsx`, `components/layout/SiteNav.tsx` y sus tests. Nada más. En particular **no** se toca `components/departamento/UnitDetail.tsx`.
- **Orden obligatorio:** el CSS va primero (Task 1). Sus selectores (`[data-nav]`, `[data-nav-row]`, …) no matchean nada mientras el componente viejo siga en su lugar, así que es un commit inerte y seguro. Al revés no: el componente nuevo sin el CSS queda sin alto.

---

### Task 1: Bloque de nav en `app/globals.css`

Portar el sistema de dos variables. Commit inerte: ningún selector nuevo matchea el DOM actual, así que el sitio queda exactamente igual.

**Files:**
- Modify: `app/globals.css` — insertar un bloque nuevo entre el kill-switch de `?sinfx=1` (termina en la línea con `html[data-fx]:not([data-fx~="grano"]) [data-grain] { display: none !important; }`) y el comentario `/* ======================== react-day-picker overrides (v10) ======================== */`

**Interfaces:**
- Consumes: nada.
- Produces: el contrato de `data-attribute` que consumen las Tasks 2 y 3.
  - Sobre el `<nav>`: `data-nav`, `data-nav-compact="true|false"`, `data-nav-open="true|false"`, `data-nav-scrub="true|false"`
  - Sobre hijos: `data-nav-row`, `data-nav-logo`, `data-nav-logo-carbon`, `data-nav-logo-marfil`, `data-nav-burger`, `data-nav-link` + `data-active="true|false"`, `data-nav-pills`, `data-nav-pill` + `data-active="true|false"`

- [ ] **Step 1: Insertar el bloque de nav**

Pegar esto justo antes del comentario `/* ======================== react-day-picker overrides (v10) ======================== */`:

```css
/* ==================== Nav: shrink + solidificado por scroll ====================
   Dos propiedades registradas —y por lo tanto interpolables— gobiernan toda la
   barra:
     --nav-p    progreso del encogido (104→76px en desktop, 80→64 en mobile)
     --nav-ink  cuánto de "barra sólida" (fondo marfil, tinta oscura, logo carbón)

   Van separadas porque son estados distintos: abrir el drawer arriba de todo
   necesita barra ALTA pero SÓLIDA (si no, el menú queda ilegible sobre la foto
   del hero).

   El valor base lo pone React por data-attribute; la animación de scroll lo
   pisa (origen animación > declaración normal). Si no hay scroll-timeline, si
   el usuario pide reduced-motion o si ?sinfx=1 mata las animaciones, sobrevive
   el valor por data-attribute y la nav vuelve al salto en dos estados. Se
   degrada sola, sin detección por JS ni riesgo de hydration mismatch. */
@property --nav-p { syntax: "<number>"; inherits: true; initial-value: 0; }
@property --nav-ink { syntax: "<number>"; inherits: true; initial-value: 0; }

@keyframes nav-scrub {
  from { --nav-p: 0; --nav-ink: 0; }
  to   { --nav-p: 1; --nav-ink: 1; }
}

[data-nav] {
  --nav-p: 0;
  --nav-ink: 0;
  /* El salto de respaldo. Alcanza con animar las dos variables: todo lo que
     deriva de ellas interpola solo. */
  transition: --nav-p 300ms ease, --nav-ink 300ms ease;
}
[data-nav][data-nav-compact="true"] { --nav-p: 1; --nav-ink: 1; }
/* !important a propósito: con el drawer abierto la barra tiene que estar
   sólida sí o sí, y esto debe ganarle también a la animación de scroll. */
[data-nav][data-nav-open="true"] { --nav-ink: 1 !important; }

/* El scrub continuo sólo existe en Home: en las internas la barra ya nace
   compacta y no hay hero contra el cual destacarse. */
@supports (animation-timeline: scroll()) {
  @media (prefers-reduced-motion: no-preference) {
    [data-nav][data-nav-scrub="true"] {
      animation: nav-scrub linear both;
      animation-timeline: scroll(root);
      animation-range: 40px 200px;
    }
  }
}

/* --- Superficie de la barra --- */
[data-nav] {
  background-color: rgb(248 245 240 / calc(var(--nav-ink) * 0.94));
  border-bottom-color: rgb(29 29 29 / calc(var(--nav-ink) * 0.08));
  box-shadow: 0 12px 34px rgb(29 29 29 / calc(var(--nav-ink) * 0.07));
  -webkit-backdrop-filter: blur(calc(var(--nav-ink) * 14px));
  backdrop-filter: blur(calc(var(--nav-ink) * 14px));
}

/* --- Alto de la fila y del logo (el shrink propiamente dicho) --- */
[data-nav-row] {
  --h-alta: 80px;
  --h-baja: 64px;
  height: calc(var(--h-alta) + (var(--h-baja) - var(--h-alta)) * var(--nav-p));
}
[data-nav-logo] {
  --h-alta: 52px;
  --h-baja: 40px;
  height: calc(var(--h-alta) + (var(--h-baja) - var(--h-alta)) * var(--nav-p));
}
@media (min-width: 768px) {
  [data-nav-row] { --h-alta: 104px; --h-baja: 76px; }
  [data-nav-logo] { --h-alta: 68px; --h-baja: 50px; }
}

/* --- Tinta: marfil sobre la foto → paleta normal sobre el marfil ---
   Aruma no tiene lago ni atardecer: el activo y el hover van ambos a
   terracota, que es el color firma. */
[data-nav-link][data-active="true"] {
  color: color-mix(in oklab, var(--color-marfil), var(--color-terracota) calc(var(--nav-ink) * 100%));
}
[data-nav-link][data-active="false"] {
  color: color-mix(in oklab, rgb(248 245 240 / .9), rgb(29 29 29 / .82) calc(var(--nav-ink) * 100%));
}
[data-nav-link]:hover { color: var(--color-terracota); }
[data-nav-burger] span {
  background-color: color-mix(in oklab, var(--color-marfil), var(--color-carbon) calc(var(--nav-ink) * 100%));
}

/* Píldoras de idioma del nav: mismo criterio que los links — el color sale de
   interpolar sobre --nav-ink, no de una clase por estado. */
[data-nav-pills] {
  border-color: color-mix(in oklab, rgb(248 245 240 / .26), rgb(29 29 29 / .16) calc(var(--nav-ink) * 100%));
}
[data-nav-pill][data-active="true"] {
  color: color-mix(in oklab, var(--color-marfil), var(--color-carbon) calc(var(--nav-ink) * 100%));
  background-color: color-mix(in oklab, rgb(248 245 240 / .16), rgb(29 29 29 / .09) calc(var(--nav-ink) * 100%));
}
[data-nav-pill][data-active="false"] {
  color: color-mix(in oklab, rgb(248 245 240 / .62), var(--color-muted) calc(var(--nav-ink) * 100%));
}
[data-nav-pill][data-active="false"]:hover {
  color: color-mix(in oklab, var(--color-marfil), var(--color-carbon) calc(var(--nav-ink) * 100%));
}

/* Crossfade del logo: dos copias del mismo PNG cruzadas por opacidad. El
   brightness-0 invert de antes no tiene estado intermedio, así que no servía
   con --nav-ink interpolando. Mismo src → una sola descarga. */
[data-nav-logo-carbon] { opacity: var(--nav-ink); }
[data-nav-logo-marfil] { opacity: calc(1 - var(--nav-ink)); }
```

- [ ] **Step 2: Verificar que Tailwind procesa el archivo sin errores**

Run:

```bash
cd aruma-web && pnpm build
```

Expected: build exitoso. Un error de sintaxis en `globals.css` lo rompe acá.

- [ ] **Step 3: Verificar que el sitio no cambió**

Los selectores nuevos son inertes: `[data-nav]` no matchea nada porque el componente actual no tiene ese atributo.

Run: `preview_start` con `{ name: "aruma-web-dev" }`, después `read_page` sobre `http://localhost:3000/es`.

Expected: la barra se ve exactamente igual que antes — logo corrido a la derecha del centro, salto de color al pasar los 60px de scroll. Eso es lo correcto en este punto.

- [ ] **Step 4: Commit**

```bash
cd aruma-web && git add app/globals.css && git commit -m "feat(nav): variables --nav-p y --nav-ink con scrub por scroll-timeline"
```

---

### Task 2: Variante `pills` del LangSwitcher

**Files:**
- Modify: `components/ui/LangSwitcher.tsx`
- Test: `tests/ui/lang-switcher.test.tsx` (crear; crear también el directorio `tests/ui/`)

**Interfaces:**
- Consumes: de Task 1, los selectores `[data-nav-pills]` y `[data-nav-pill][data-active]`.
- Produces: `<LangSwitcher variant="pills" />`. La firma pasa de `{ variant?: "light" | "dark" }` a `{ variant?: "light" | "dark" | "pills" }`. Las variantes `light` y `dark` **no cambian de comportamiento**: `light` la usan el nav mobile y el drawer, `dark` la usa el footer.

- [ ] **Step 1: Escribir el test que falla**

Crear `tests/ui/lang-switcher.test.tsx`:

```tsx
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
    render(<LangSwitcher variant="pills" />);
    fireEvent.click(screen.getByText("pt"));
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
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run:

```bash
cd aruma-web && pnpm vitest run tests/ui/lang-switcher.test.tsx
```

Expected: FAIL. Los tests de `pills` fallan porque `variant="pills"` cae al camino de `light` y no hay ningún `[data-nav-pills]` en el DOM. Los dos últimos (`light` y `dark`) deberían pasar ya.

- [ ] **Step 3: Implementar la variante**

En `components/ui/LangSwitcher.tsx`, ampliar el tipo de `variant` y agregar el camino `pills` **antes** del `return` actual:

```tsx
export function LangSwitcher({
  variant = "light",
}: {
  variant?: "light" | "dark" | "pills";
}) {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();

  // "pills": grupo de píldoras del nav. Los colores no se deciden acá — los
  // interpola globals.css sobre --nav-ink, igual que los links del nav.
  if (variant === "pills") {
    return (
      <div
        data-nav-pills
        className="flex items-center gap-[2px] rounded-full border border-solid p-[4px]"
      >
        {LOCALES.map((l) => (
          <button
            key={l}
            type="button"
            data-nav-pill
            data-active={l === locale}
            onClick={() => router.replace(pathname, { locale: l })}
            className="cursor-pointer rounded-full px-[11px] py-[6px] text-[11.5px] uppercase tracking-[0.1em] transition-[background-color,color] duration-200 data-[active=false]:font-semibold data-[active=true]:font-bold"
          >
            {l}
          </button>
        ))}
      </div>
    );
  }

  const sep = variant === "dark" ? "text-[#34302b]" : "text-bronce";
  // ...el resto del componente queda tal cual está hoy
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run:

```bash
cd aruma-web && pnpm vitest run tests/ui/lang-switcher.test.tsx
```

Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
cd aruma-web && git add components/ui/LangSwitcher.tsx tests/ui/lang-switcher.test.tsx && git commit -m "feat(nav): variante pills del LangSwitcher"
```

---

### Task 3: Reescribir `SiteNav`

El grueso del trabajo. Grilla `1fr_auto_1fr`, crossfade del logo, y React dejando de decidir colores.

**Files:**
- Modify: `components/layout/SiteNav.tsx`
- Test: `tests/layout/site-nav.test.tsx` (crear; crear también el directorio `tests/layout/`)

**Interfaces:**
- Consumes: de Task 1 los selectores CSS; de Task 2 `<LangSwitcher variant="pills" />`.
- Produces: nada que consuman otras tasks. `SiteNav` sigue exportándose como `export function SiteNav()` sin props, y sus cuatro consumidores (`app/[locale]/page.tsx`, `app/[locale]/tarifas/page.tsx`, `app/[locale]/departamentos/[slug]/page.tsx`, `components/legal/LegalPage.tsx`) no cambian.

**Cambios de estado respecto del componente actual:**
- `scrolled` se renombra a `solid` y su `useEffect` deja de tener la rama `if (!isHome) { setScrolled(true); return; }`. La compactitud pasa a derivarse: `const compact = !isHome || solid;`
- El booleano derivado `transparent` **se elimina**.
- `linkClass(section, active, transparent)` pierde el tercer parámetro: `linkClass(section, active)`.

- [ ] **Step 1: Escribir el test que falla**

Crear `tests/layout/site-nav.test.tsx`:

```tsx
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
  });

  it("la fila ocupa el ancho completo, sin contenedor de 1320px", () => {
    const { container } = render(<SiteNav />);
    const fila = container.querySelector("[data-nav-row]") as HTMLElement;
    expect(fila.className).toContain("lg:px-16");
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
    expect(fila.className).not.toMatch(/(^|\s)py-/);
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
    for (const img of container.querySelectorAll("[data-nav-logo] img")) {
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
    for (const link of container.querySelectorAll("[data-nav-link]")) {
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
    expect(container.querySelector("[data-nav-pills]")).not.toBeNull();
  });
});
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run:

```bash
cd aruma-web && pnpm vitest run tests/layout/site-nav.test.tsx
```

Expected: FAIL. El componente actual no tiene `data-nav`, así que `container.querySelector("[data-nav]")!` da `null` y explota con `TypeError: Cannot read properties of null`.

- [ ] **Step 3: Reescribir el componente**

Reemplazar el contenido completo de `components/layout/SiteNav.tsx`:

```tsx
"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/lib/i18n/navigation";
import { LangSwitcher } from "@/components/ui/LangSwitcher";
import { useSectionSpy } from "@/lib/hooks/useSectionSpy";

// Logo oficial alargado (Cloudinary) servido en 256px para nitidez retina
const LOGO_URL =
  "https://res.cloudinary.com/djtvjkcu6/image/upload/f_auto,q_auto,w_256/v1783166702/ArumaLodge/ALARGADA_vs5bwo.png";

export function SiteNav() {
  const t = useTranslations("nav");
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const active = useSectionSpy();
  const pathname = usePathname();
  const isHome = pathname === "/";
  const sectionHref = (id: string) => (isHome ? `#${id}` : `/#${id}`);
  // Alto y color viven en CSS, gobernados por --nav-p y --nav-ink (ver
  // globals.css). Acá sólo se publica el estado de respaldo por data-attribute:
  // donde hay scroll-timeline la animación lo pisa y el cambio es continuo.
  // `compact` es el alto; la solidez además la fuerza el drawer abierto, porque
  // el menú necesita fondo marfil aunque la barra siga alta sobre el hero.
  const compact = !isHome || solid;

  useEffect(() => {
    const onScroll = () => setSolid(window.scrollY > 60);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Bloquea el scroll del body cuando el drawer está abierto
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  // Dos copias del mismo PNG cruzadas por opacidad, en lugar del
  // `brightness-0 invert` condicional de antes: un filtro está o no está, y con
  // --nav-ink interpolando hacía falta un estado intermedio. La copia carbón va
  // en flujo normal y define el ancho; la marfil se apoya encima en absolute,
  // así el ratio lo sigue poniendo el PNG y no hay medida hardcodeada.
  const logoLockup = (
    <span data-nav-logo className="relative inline-flex items-center">
      <img
        data-nav-logo-carbon
        src={LOGO_URL}
        alt=""
        aria-hidden
        className="block h-full w-auto"
      />
      <img
        data-nav-logo-marfil
        src={LOGO_URL}
        alt=""
        aria-hidden
        className="absolute inset-0 h-full w-full object-contain [filter:brightness(0)_invert(1)]"
      />
    </span>
  );

  const sections: { id: string; label: string }[] = [
    { id: "marca", label: t("brand") },
    { id: "departamentos", label: t("apartments") },
    { id: "experiencias", label: t("experiences") },
    { id: "galeria", label: t("gallery") },
    { id: "contacto", label: t("contact") },
  ];

  const navLinks = (
    <>
      {sections.map(({ id, label }) =>
        isHome ? (
          <a
            key={id}
            href={`#${id}`}
            data-section={id}
            data-nav-link
            data-active={id === active}
            onClick={() => setOpen(false)}
            className={linkClass(id, active)}
          >
            {label}
          </a>
        ) : (
          <Link
            key={id}
            href={sectionHref(id)}
            data-nav-link
            data-active={id === active}
            onClick={() => setOpen(false)}
            className={linkClass(id, active)}
          >
            {label}
          </Link>
        ),
      )}
    </>
  );

  return (
    <>
      {/* Mobile backdrop — oscurece el contenido detrás del drawer */}
      <div
        className="lg:hidden fixed inset-0 z-40 bg-carbon/35 transition-opacity duration-300"
        style={{ opacity: open ? 1 : 0, pointerEvents: open ? "auto" : "none" }}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <nav
        data-nav
        data-nav-compact={compact}
        data-nav-open={open}
        data-nav-scrub={isHome}
        className="fixed top-0 left-0 right-0 z-50 border-b border-solid"
      >
        {/* Ancho completo a propósito (el resto del sitio usa max-w-[1320px]):
            además de que una barra fija que respira lee mejor, es lo que hace
            que el logo quede en el centro del VIEWPORT y no del contenedor.

            Grilla de tres pistas con las laterales iguales (1fr_auto_1fr). Con
            flex+justify-between —lo que había antes— el hijo del medio sólo
            queda centrado si los grupos laterales miden lo mismo, y nunca lo
            hacen: cinco links a la izquierda contra idioma+botón a la derecha.
            Tampoco sirve el auto_minmax(0,1fr)_auto de La Casa del Lago: eso
            centra los LINKS, no el logo.

            Grid en todos los breakpoints, no sólo en lg+: el centro es el logo
            y el logo nunca desaparece, así que no hay riesgo de que el grupo
            derecho caiga en la columna del medio. */}
        <div
          data-nav-row
          className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-[clamp(14px,2vw,32px)] px-5 md:px-10 lg:px-16"
        >
          {/* IZQUIERDA — hamburguesa (mobile) + links (lg+).
              min-w-0 + overflow-hidden: sin eso, los links en inglés y
              portugués empujan la pista y descentran el logo. */}
          <div className="flex min-w-0 items-center gap-[30px] overflow-hidden">
            <button
              type="button"
              data-nav-burger
              aria-label={open ? "Cerrar menú" : "Abrir menú"}
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="lg:hidden flex flex-col items-center justify-center w-8 h-8 -ml-1"
            >
              <span
                className="block w-6 h-px transition-transform duration-300"
                style={{ transform: open ? "translateY(4px) rotate(45deg)" : "none" }}
              />
              <span
                className="block w-6 h-px transition-opacity duration-300 my-[5px]"
                style={{ opacity: open ? 0 : 1 }}
              />
              <span
                className="block w-6 h-px transition-transform duration-300"
                style={{ transform: open ? "translateY(-4px) rotate(-45deg)" : "none" }}
              />
            </button>
            <div className="hidden lg:flex items-center gap-[30px]">{navLinks}</div>
          </div>

          {/* CENTRO — logo */}
          {isHome ? (
            <a href="#top" aria-label="Aruma Lodge" className="flex items-center no-underline">
              {logoLockup}
            </a>
          ) : (
            <Link href="/" aria-label="Aruma Lodge" className="flex items-center no-underline">
              {logoLockup}
            </Link>
          )}

          {/* DERECHA — idioma + reservar */}
          <div className="flex min-w-0 items-center justify-end gap-[14px] md:gap-[22px]">
            <span className="hidden sm:block">
              <LangSwitcher variant="pills" />
            </span>
            <Link
              href="/reservas"
              className="inline-flex items-center justify-center whitespace-nowrap rounded-[2px] bg-terracota px-[18px] py-[11px] text-[12px] font-bold uppercase tracking-[.14em] text-marfil no-underline shadow-[0_8px_24px_rgba(29,29,29,.22)] transition-[background,transform] duration-300 hover:-translate-y-px hover:bg-terracota-hover md:px-[clamp(18px,1.8vw,26px)] md:py-[13px]"
            >
              {t("book")}
            </Link>
          </div>
        </div>

        {/* Mobile drawer */}
        <div
          className="lg:hidden overflow-hidden transition-[max-height,opacity] duration-300 ease-[cubic-bezier(.16,.84,.44,1)] bg-marfil"
          style={{ maxHeight: open ? 420 : 0, opacity: open ? 1 : 0 }}
          aria-hidden={!open}
        >
          <div className="px-5 pb-8 pt-2 flex flex-col gap-1 border-t border-[#E7E0D4]">
            {navLinks}
            <div className="mt-4 pt-4 border-t border-[#E7E0D4] flex items-center justify-between">
              <LangSwitcher variant="light" />
            </div>
          </div>
        </div>
      </nav>
    </>
  );
}

// El color ya no se decide acá: lo resuelve globals.css interpolando sobre
// --nav-ink según data-active. Sólo queda el peso tipográfico del activo.
function linkClass(section: string, active: string) {
  return [
    "text-[15px] md:text-[13px] tracking-[.04em] no-underline transition-colors duration-[250ms] py-3 md:py-0 md:whitespace-nowrap",
    section === active ? "md:font-medium" : "",
  ].join(" ");
}
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run:

```bash
cd aruma-web && pnpm vitest run tests/layout/site-nav.test.tsx
```

Expected: PASS, 15 tests.

- [ ] **Step 5: Correr la suite completa y el typecheck**

Run:

```bash
cd aruma-web && pnpm test && pnpm exec tsc --noEmit && pnpm lint
```

Expected: todo verde. Si algún test viejo asumía el layout anterior de la barra, arreglarlo acá.

- [ ] **Step 6: Commit**

```bash
cd aruma-web && git add components/layout/SiteNav.tsx tests/layout/site-nav.test.tsx && git commit -m "feat(nav): grilla 1fr_auto_1fr con el logo al centro y tinta desde CSS"
```

---

### Task 4: Verificación en el navegador

Los tests de vitest cubren el contrato de DOM. Lo que **no** cubren es lo que motivó el cambio: que el scrub sea continuo, que el logo esté centrado al pixel y que el drawer sea legible. Eso se verifica a mano en el navegador.

**Files:**
- Ninguno, salvo que aparezca un defecto. En ese caso se corrige en el archivo que corresponda y se vuelve a correr la suite de la Task 3.

**Interfaces:**
- Consumes: el resultado de las Tasks 1–3.
- Produces: nada.

- [ ] **Step 1: Levantar el dev server**

Usar `preview_start` con `{ name: "aruma-web-dev" }`. Navegar a `http://localhost:3000/es`.

Nunca levantar el server con Bash.

- [ ] **Step 2: Verificar el scrub continuo**

Con `javascript_tool`, medir el alto de la fila en tres posiciones de scroll:

```js
(async () => {
  const medir = () => {
    const fila = document.querySelector("[data-nav-row]");
    const nav = document.querySelector("[data-nav]");
    return {
      y: window.scrollY,
      alto: fila.getBoundingClientRect().height,
      fondo: getComputedStyle(nav).backgroundColor,
    };
  };
  const out = [];
  for (const y of [0, 60, 120, 180, 250]) {
    window.scrollTo(0, y);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    out.push(medir());
  }
  window.scrollTo(0, 0);
  return out;
})();
```

Expected: el alto baja de forma **monótona y gradual** de ~104px a ~76px entre y=40 y y=200, y la opacidad del fondo sube en paralelo. Lo que NO debe pasar: dos valores planos con un salto entre y=60 y y=120.

- [ ] **Step 3: Verificar que el logo está centrado**

```js
(() => {
  const logo = document.querySelector("[data-nav-logo]").getBoundingClientRect();
  return {
    centroLogo: logo.left + logo.width / 2,
    centroViewport: window.innerWidth / 2,
    desvio: Math.abs(logo.left + logo.width / 2 - window.innerWidth / 2),
  };
})();
```

Expected: `desvio` menor a 1px.

Repetir con `resize_window` en `mobile` (375px) y en `tablet` (768px), y después navegar a `http://localhost:3000/es/tarifas` y repetir las tres medidas. En las cuatro combinaciones el desvío debe ser sub-pixel.

- [ ] **Step 4: Verificar el drawer sobre el hero**

Con `resize_window` en `mobile`, en Home y con `scrollY = 0`, hacer click en la hamburguesa. Después:

```js
(() => {
  const nav = document.querySelector("[data-nav]");
  const fila = document.querySelector("[data-nav-row]");
  const link = document.querySelector("[data-nav-link]");
  return {
    open: nav.dataset.navOpen,
    alto: fila.getBoundingClientRect().height,
    fondo: getComputedStyle(nav).backgroundColor,
    colorLink: getComputedStyle(link).color,
  };
})();
```

Expected: `alto` ~80px (barra **alta**, `--nav-p` sigue en 0), fondo marfil casi opaco (**sólida**, `--nav-ink` forzado a 1), y el color del link oscuro y legible. Tomar un `screenshot` como prueba.

- [ ] **Step 5: Verificar la página interna**

Navegar a `http://localhost:3000/es/tarifas` con el scroll arriba de todo.

Expected: la barra nace compacta y sólida, sin flash transparente en la carga. `data-nav-scrub` debe ser `"false"`.

- [ ] **Step 6: Verificar la degradación**

Navegar a `http://localhost:3000/es?sinfx=1` — el kill-switch existente mata animaciones y transiciones CSS.

Expected: la barra sigue siendo usable y legible en ambos estados. Cambia de golpe en vez de interpolar; eso es lo esperado. Lo que no debe pasar: barra sin alto, texto ilegible o logo invisible.

- [ ] **Step 7: Verificar los tres idiomas**

Navegar a `/en` y a `/pt` (los labels más largos) y repetir la medición del Step 3 en desktop.

Expected: el logo sigue centrado y no hay scroll horizontal (`document.documentElement.scrollWidth <= window.innerWidth`).

- [ ] **Step 8: Revisar la consola**

Usar `read_console_messages` con `onlyErrors: true` y `preview_logs` con `level: "error"`.

Expected: sin errores. En particular, sin warnings de hydration mismatch — los `data-attribute` se calculan igual en server y cliente porque `solid` arranca en `false`.

- [ ] **Step 9: Build de producción**

```bash
cd aruma-web && pnpm build
```

Expected: build exitoso.

- [ ] **Step 10: Commit si hubo correcciones**

Si los steps anteriores no encontraron nada, no hay nada que commitear y la task termina acá. Si hubo correcciones:

```bash
cd aruma-web && git add -A && git commit -m "fix(nav): <lo que se corrigió>"
```

---

## Riesgos conocidos

- **`animation-range` con `scroll(root)`** necesita que el scroll lo maneje el documento. El sitio usa Lenis (`components/motion/LenisProvider.tsx`) para smooth scroll. Lenis por defecto scrollea el `window`, así que `scroll(root)` funciona — pero si el scrub no se mueve en el Step 2 de la Task 4, ese es el primer sospechoso: revisar si Lenis está en modo `wrapper`/`content` sobre un div en lugar del documento.
- **`UnitDetail.tsx:189`** compensa la barra con `pt-[120px] md:pt-[138px]` a mano. La fila desktop pasa de ~84px a 104px, así que el margen baja de 54px a 34px. Sigue holgado, pero si en la Task 4 el título de una unidad se ve apretado, es esto. Queda fuera de alcance: anotarlo, no corregirlo sin consultar.
