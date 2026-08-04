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
        width={256}
        height={195}
        className="block h-full w-auto"
      />
      <img
        data-nav-logo-marfil
        src={LOGO_URL}
        alt=""
        aria-hidden
        width={256}
        height={195}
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
          // El padding baja justo en lg no por parche sino porque ahí es
          // donde los cinco links dejan de estar ocultos y empiezan a competir
          // por la pista lateral. La rampa arranca en ~16px a 1024px y sube sin
          // saltos hasta el techo de 64px a 1440px, en vez de volver a subir de
          // golpe en xl como antes. El arranque es bajo a propósito: cada píxel
          // de padding acá cuesta un píxel de margen antes de que se recorte el
          // último link, y el peor caso (Home en español, con la barra alta y
          // el logo ancho) deja 11.5px medidos a 1024px. Por debajo de lg,
          // px-5/md:px-10 quedan igual que siempre.
          className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-[clamp(14px,2vw,32px)] px-5 md:px-10 lg:px-[clamp(16px,calc(11.54vw-102px),64px)]"
        >
          {/* IZQUIERDA — hamburguesa (mobile) + links (lg+).
              min-w-0 + overflow-clip: sin eso, los links en inglés y
              portugués empujan la pista y descentran el logo. `clip` en vez de
              `hidden` a propósito (mismo criterio que el guard de scroll
              horizontal en globals.css): `hidden` convierte la pista en
              contenedor de scroll, y si algún día los links no entran (fuente
              mínima más grande, zoom de sólo texto, un label más largo) tabular
              hasta un link tapado scrollea ESE contenedor para revelarlo,
              corriendo toda la fila de links y sin forma de volver. `clip`
              recorta igual mas no crea contenedor de scroll. */}
          <div className="flex min-w-0 items-center gap-[30px] overflow-clip">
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
            {/* Gap achicado en lg por el mismo motivo que el padding de arriba:
                con 4 gaps entre 5 links, bajarlo acá suma el ancho que falta
                para no cortar "Contacto"; a partir de xl vuelve a 30px. */}
            <div className="hidden lg:flex items-center gap-[16px] xl:gap-[30px]">{navLinks}</div>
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

          {/* DERECHA — idioma + reservar.
              Esta pista, no la izquierda, es la más ajustada de las dos: el
              punto más apretado de todo el rango es 640px, donde `sm:` prende
              las píldoras de idioma pero `md:px-10` todavía no entró — cada
              pista `1fr` mide ~252px y el grupo derecho (píldoras ~130px +
              gap 14px + CTA ~115px) necesita ~259px. Entra, pero con margen
              fino, y como acá no hay clipping, si algún día no entra falla
              solapando el logo en vez de recortar texto. */}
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
          // Cerrado, el drawer sigue siendo `display:block` (lo colapsa
          // max-height, no display), así que sus 5 links seguían recibiendo
          // foco: tabular desde el burger caía en enlaces invisibles, y encima
          // dentro de un subárbol aria-hidden — combinación que la spec
          // prohíbe. `inert` los saca del tab order y del árbol de
          // accesibilidad sin tocar la animación. En lg+ no hacía falta porque
          // ahí `lg:hidden` sí aplica display:none.
          inert={!open}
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
    "text-[15px] md:text-[13px] tracking-[.04em] no-underline py-3 md:py-0 md:whitespace-nowrap",
    section === active ? "md:font-medium" : "",
  ].join(" ");
}
