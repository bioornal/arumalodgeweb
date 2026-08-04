# Navbar: portar la estructura de La Casa del Lago, con el logo al centro

**Fecha:** 2026-07-30
**Estado:** diseño aprobado, pendiente de implementación

## Problema

La barra de Aruma (`components/layout/SiteNav.tsx`) y la de La Casa del Lago
(`../la-casa-del-lago-web/components/layout/SiteNav.tsx`) resuelven el mismo
problema —barra fija que arranca transparente sobre el hero y se solidifica al
scrollear— con arquitecturas distintas. La de Aruma quedó atrás en cuatro
puntos concretos:

1. **Salta en dos estados.** Un solo booleano de React (`scrolled`, umbral
   `window.scrollY > 60`) decide todo: fondo, borde, sombra, color de links,
   color de la hamburguesa, filtro del logo. Cruzar los 60px es un salto de
   300ms entre dos estados fijos. La barra no encoge.

2. **El color se decide en JS, por class-swap.** El booleano derivado
   `transparent` (`SiteNav.tsx:49`) se pasa a `linkClass(section, active,
   transparent)` y a seis `[...].join(" ")` inline para la hamburguesa. Cada
   estado nuevo multiplica ramas.

3. **El logo no está centrado.** El contenedor es
   `flex items-center justify-between` sobre `max-w-[1320px]`. Con flex, el hijo
   del medio solo queda centrado si los grupos laterales miden exactamente lo
   mismo, y nunca lo hacen: a la izquierda hay cinco links, a la derecha
   selector de idioma + botón. El logo queda corrido.

4. **El logo cambia con un filtro que no interpola.** `brightness-0 invert`
   está o no está (`SiteNav.tsx:145`); no hay estado intermedio posible.

## Objetivo

Que la barra de Aruma tenga la **misma estructura** que la de La Casa del Lago
—variables CSS registradas, scrub continuo por scroll, tinta interpolada, ancho
completo, píldoras de idioma— manteniendo **el logo al centro**, que es la
identidad visual de Aruma y la única desviación deliberada respecto del
original.

No objetivos:

- Cambiar la paleta, la tipografía o el contenido de los links.
- Tocar el drawer mobile más allá de lo que exija la nueva tinta.
- Rediseñar el botón RESERVAR. Adopta tamaño y peso del original, pero conserva
  el radio de 2px de Aruma (`--radius-boton`) para no romper la coherencia con
  el resto de los botones del sitio.
- Tocar otras páginas o componentes.

## Arquitectura

### Dos propiedades registradas gobiernan toda la barra

En `app/globals.css`, portadas tal cual de La Casa del Lago:

```css
@property --nav-p   { syntax: "<number>"; inherits: true; initial-value: 0; }
@property --nav-ink { syntax: "<number>"; inherits: true; initial-value: 0; }
```

- `--nav-p` — progreso del **encogido**: alto de la fila y alto del logo.
- `--nav-ink` — cuánto de **barra sólida**: fondo marfil, borde, sombra, blur,
  tinta oscura de links/hamburguesa/píldoras, y la versión carbón del logo.

Van separadas porque son estados distintos: abrir el drawer arriba de todo
necesita barra **alta pero sólida**. Si fueran una sola variable, el menú
desplegado quedaría ilegible sobre la foto del hero.

Ser `@property` registradas es lo que las hace **interpolables**: todo lo que
deriva de ellas por `calc()` o `color-mix()` interpola solo, sin declarar una
transición por propiedad.

### React deja de decidir colores

El componente publica estado por `data-attribute` sobre el `<nav>` y nada más:

| Atributo          | Valor                        | Efecto                       |
|-------------------|------------------------------|------------------------------|
| `data-nav`        | (presencia)                  | ancla de todas las reglas    |
| `data-nav-compact`| `!isHome \|\| solid`         | `--nav-p: 1; --nav-ink: 1`   |
| `data-nav-open`   | drawer abierto               | `--nav-ink: 1 !important`    |
| `data-nav-scrub`  | `isHome`                     | habilita el scrub continuo   |

Consecuencias en el código:

- El booleano derivado `transparent` **desaparece**.
- `linkClass(section, active, transparent)` pierde el tercer parámetro y queda
  reducido a tipografía: `linkClass(section, active)`. El color sale de CSS.
- Los seis `[...].join(" ")` inline de la hamburguesa se reemplazan por
  `data-nav-burger` en el `<button>`; el color de los tres `<span>` lo pone CSS.
- El estado `scrolled` se renombra a `solid` y deja de hacer `setScrolled(true)`
  en páginas internas: la compactitud pasa a derivarse de `!isHome || solid`,
  igual que el original.

### Scrub continuo, con degradación automática

```css
@supports (animation-timeline: scroll()) {
  @media (prefers-reduced-motion: no-preference) {
    [data-nav][data-nav-scrub="true"] {
      animation: nav-scrub linear both;
      animation-timeline: scroll(root);
      animation-range: 40px 200px;
    }
  }
}
```

El valor base lo pone React por `data-attribute`; la animación de scroll lo pisa
(origen animación > declaración normal). Si el browser no soporta
`scroll-timeline`, si el usuario pide reduced-motion, o si `?sinfx=1` mata las
animaciones vía el kill-switch existente (`html[data-fx]:not([data-fx~="css"])`),
sobrevive el valor por `data-attribute` y la barra vuelve al salto de dos
estados con `transition: --nav-p 300ms ease, --nav-ink 300ms ease`.

Se degrada sola: sin detección por JS, sin riesgo de hydration mismatch.

El scrub existe **solo en Home**. En las internas la barra nace compacta y no
hay hero contra el cual destacarse.

El listener de scroll de React se conserva —es el que alimenta el estado de
respaldo— pero deja de ser el mecanismo principal.

## Layout: la desviación deliberada

Es el único punto donde el diseño se aparta del original, y hay que hacerlo bien
porque es la razón de ser del pedido.

La Casa del Lago usa `lg:grid-cols-[auto_minmax(0,1fr)_auto]` porque su centro
son los links: las pistas laterales se autodimensionan y el centro absorbe el
resto. Con el **logo** al centro esa grilla **no lo centra**, por la misma razón
por la que hoy no lo centra el flex: las pistas laterales nunca miden lo mismo.

La grilla correcta es **`grid-cols-[1fr_auto_1fr]`**: pistas laterales de ancho
idéntico, logo en el centro geométrico.

Segunda diferencia: La Casa usa flex abajo de lg y grid recién en lg+, porque
sus links van `display: none` en mobile y el grid los sacaría del flujo dejando
al grupo derecho en la columna del medio. En Aruma el centro es el logo, que
**siempre existe** — así que la grilla va en **todos los breakpoints**, y el logo
queda centrado también en mobile (hoy no lo está).

Distribución:

- **Izquierda** — hamburguesa (`< lg`) + links de sección (`lg+`)
- **Centro** — logo
- **Derecha** — píldoras de idioma + RESERVAR

Ancho completo a propósito, como el original: `px-5 md:px-10
lg:px-[clamp(16px,calc(11.54vw-102px),64px)]` (no el paso fijo `px-5 /
md:px-10 / lg:px-16` de esta descripción original). Mobile y tablet quedan
fijos; el ajuste está sólo en `lg`, que es exactamente donde cinco links más
las píldoras y el CTA tienen que entrar en la pista izquierda o derecha en
español: arranca apretado en ~16px a 1024px y rampea sin saltos hasta el techo
de 64px a 1440px, en vez de quedar fijo por debajo de lo que pide el resto del
sitio.

El arranque es bajo a propósito. Cada píxel de padding en `lg` cuesta un píxel
de margen antes de que se recorte el último link. Medido a 1024px en el peor
caso —Home en español, donde la barra está en su estado alto y el logo es más
ancho—: con 24px de arranque el margen caía a 3.4px, que entra pero no tolera
una traducción más larga ni un tamaño de fuente aumentado; con 16px queda en
11.5px.

Se abandona el `max-w-[1320px] mx-auto` actual. Una barra fija que respira lee mejor que una
"casi alineada" con el contenido, y además es lo que hace que el logo quede en
el centro del **viewport** y no del contenedor.

Las pistas laterales llevan `min-w-0` y el grupo izquierdo `overflow-clip`:
con `1fr_auto_1fr` y links largos en tres idiomas, sin eso el contenido empuja
la grilla y descentra el logo.

## Logo: crossfade en lugar de filtro

Mismo problema que resolvió el isotipo de La Casa del Lago, misma solución.

`brightness-0 invert` no tiene estado intermedio, así que con `--nav-ink`
interpolando no serviría. Se renderizan **dos copias del mismo PNG** superpuestas
en un contenedor `relative`, cruzadas por opacidad:

```css
[data-nav-logo-carbon] { opacity: var(--nav-ink); }
[data-nav-logo-marfil] { opacity: calc(1 - var(--nav-ink)); }
```

La copia "marfil" es el mismo `src` con `filter: brightness(0) invert(1)`
aplicado de forma fija. Ambas van `alt="" aria-hidden`; el nombre accesible lo
da el `aria-label="Aruma Lodge"` del enlace que las envuelve, que ya existe.

Es una sola descarga: mismo `src`, el browser lo cachea.

## Alturas interpoladas

```css
[data-nav-row]  { --h-alta: 80px; --h-baja: 64px; }
[data-nav-logo] { --h-alta: 52px; --h-baja: 40px; }

@media (min-width: 768px) {
  [data-nav-row]  { --h-alta: 104px; --h-baja: 76px; }
  [data-nav-logo] { --h-alta: 68px;  --h-baja: 50px; }
}
```

Ambos con `height: calc(var(--h-alta) + (var(--h-baja) - var(--h-alta)) * var(--nav-p))`.

El alto lo pone la fila, no el padding: se elimina el `py-2` actual.

El contenedor de las dos copias del logo no necesita `aspect-ratio` declarado:
la copia carbón va en flujo normal (`h-full w-auto`) y define el ancho, y la
copia marfil va `absolute inset-0 h-full w-full object-contain` encima. Así el
ratio lo sigue poniendo el PNG y no hay que hardcodear una medida.

## Tinta

Toda derivada por `color-mix(in oklab, <sobre-foto>, <sobre-marfil> calc(var(--nav-ink) * 100%))`:

- Superficie: fondo `rgb(248 245 240 / calc(var(--nav-ink) * .94))`, borde
  `rgb(29 29 29 / calc(var(--nav-ink) * .08))`, sombra y `backdrop-filter:
  blur(calc(var(--nav-ink) * 14px))`.
- Link activo: marfil → **terracota**.
- Link inactivo: `rgb(248 245 240 / .9)` → `rgb(29 29 29 / .82)`.
- Hover: **terracota**.
- Hamburguesa: marfil → carbón.
- Píldoras de idioma: mismo criterio (ver abajo).

Dos diferencias de paleta respecto del original: Aruma no tiene `--color-lago`
ni `--color-atardecer`. El link activo y el hover van **ambos a terracota**, que
ya es el color firma de Aruma y el que hoy usa el activo. Los valores de marfil
y carbón son los de Aruma (`#f8f5f0`, `#1d1d1d`), no los de La Casa.

## LangSwitcher: variante `pills`

Se agrega a `components/ui/LangSwitcher.tsx` una tercera variante `"pills"`,
portada del original: grupo con borde redondeado, `data-nav-pills` en el
contenedor y `data-nav-pill` + `data-active` en cada botón. Los colores no se
deciden en el componente — los interpola `globals.css` sobre `--nav-ink`, igual
que los links.

Las variantes `light` y `dark` existentes quedan intactas: `dark` la usa el
footer y el drawer mobile sigue usando `light`.

## Alcance

Tres archivos:

- `components/layout/SiteNav.tsx` — reescritura del layout y del manejo de estado.
- `app/globals.css` — bloque nuevo de nav, insertado antes de los overrides de
  react-day-picker.
- `components/ui/LangSwitcher.tsx` — variante `pills` agregada.

`components/departamento/UnitDetail.tsx:189` tiene `pt-[120px] md:pt-[138px]`
hardcodeado para compensar la barra. Con fila de 104px en desktop sigue holgado
(hoy la barra mide ~84px, así que el margen se reduce de 54px a 34px pero no se
rompe). No se toca.

## Verificación

Sin tests automatizados: es capa de presentación pura. Se verifica en el
navegador, en Home y en una interna:

1. **Scrub continuo** — scrollear lento de 0 a 250px en Home: alto, fondo y
   tinta cambian de forma continua, sin salto en los 60px.
2. **Logo centrado** — medir en desktop y en mobile que el centro del logo
   coincide con el centro del viewport, en Home y en `/tarifas`.
3. **Drawer sobre el hero** — abrir el menú con `scrollY = 0` en Home: la barra
   queda **alta y sólida**, con los links legibles.
4. **Interna** — `/tarifas` nace compacta y sólida, sin flash transparente.
5. **Degradación** — con `?sinfx=1` la barra sigue siendo usable y legible en
   ambos estados (salto, no scrub).
6. **Tres idiomas** — con los links en inglés y portugués (los más largos), el
   logo sigue centrado y nada se desborda.
