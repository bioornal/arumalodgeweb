"use client";
import { useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { fxAllowed } from "@/lib/fx";

gsap.registerPlugin(ScrollTrigger);

export type FigureKind = "mariposa" | "flor" | "orquidea" | "colibri" | "hoja" | "coati" | "bambu";

const WING_FORE = "M47 52 C 30 24, 10 22, 8 38 C 7 50, 26 56, 47 55 Z";
const WING_HIND = "M47 57 C 32 62, 20 78, 30 84 C 40 89, 48 72, 47 58 Z";
const ANTENAS = "M50 42 C 46 32, 41 27, 37 24 M50 42 C 54 32, 59 27, 63 24";

// Flor tradicional simple: 5 pétalos suaves y botón central
const FLOR_PETALO_1 = "M50 44 C 40 28, 42 12, 50 12 C 58 12, 60 28, 50 44 Z";
const FLOR_PETALO_2 = "M53 48 C 70 34, 85 40, 86 48 C 87 56, 71 63, 53 48 Z";
const FLOR_PETALO_3 = "M52 52 C 67 67, 72 83, 64 87 C 56 91, 46 76, 52 52 Z";
const FLOR_PETALO_4 = "M48 52 C 54 76, 44 91, 36 87 C 28 83, 33 67, 48 52 Z";
const FLOR_PETALO_5 = "M47 48 C 29 63, 13 56, 14 48 C 15 40, 30 34, 47 48 Z";

function Figure({ kind }: { kind: FigureKind }) {
  if (kind === "mariposa") {
    return (
      <>
        <path d={WING_FORE} />
        <path d={WING_HIND} />
        <g transform="translate(100 0) scale(-1 1)">
          <path d={WING_FORE} />
          <path d={WING_HIND} />
        </g>
        <ellipse cx="50" cy="56" rx="2.6" ry="14" />
        <path d={ANTENAS} fill="none" stroke="currentColor" strokeWidth="1.4" />
      </>
    );
  }
  // Flor tradicional simple
  return (
    <>
      <path d={FLOR_PETALO_1} />
      <path d={FLOR_PETALO_2} />
      <path d={FLOR_PETALO_3} />
      <path d={FLOR_PETALO_4} />
      <path d={FLOR_PETALO_5} />
      <circle cx="50" cy="50" r="5" />
    </>
  );
}

// Figura selvática decorativa que arranca como contorno vacío y se "llena" de
// color sólido de abajo hacia arriba a medida que la sección entra en el
// viewport (scrub). Va POR DETRÁS del contenido: z-0, mientras los
// contenedores de sección están en z-[1]. Colocarla dentro de una
// <section class="relative"> en una zona de aire (padding/margen) para que no
// cruce texto ni imágenes. REGLA: offset + size tiene que entrar en el padding
// vertical de la sección (top-N + size <= padding-top, ídem abajo). Apoyarse en
// el margen horizontal no alcanza: con max-w + px-12 el aire lateral se come
// entero entre md y lg y la figura termina encima del kicker.
// `data-selva-figure` la ancla al trazado de SelvaTrail, que conecta todas las
// figuras.
export function SelvaFigure({
  kind,
  className = "",
  color = "#23362B",
  size = 110,
  flip = false,
}: {
  kind: FigureKind;
  className?: string;
  color?: string;
  size?: number;
  flip?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!fxAllowed("figuras")) return;
      const el = fillRef.current;
      if (!el) return;
      // Oculta en mobile (display:none) o sin layout (jsdom): sin trigger,
      // el relleno queda en su estado SSR (vacío)
      if (!ref.current || ref.current.getBoundingClientRect().height === 0) return;
      // El llenado corre SIEMPRE (incluso con prefers-reduced-motion): no es
      // animación autónoma — lo conduce el scroll del usuario y sin scroll es
      // estático. Sin JS queda el contorno, que ya es un estado válido.
      gsap.fromTo(
        el,
        { clipPath: "inset(100% 0 0 0)" },
        {
          clipPath: "inset(0% 0 0 0)",
          ease: "none",
          scrollTrigger: {
            trigger: ref.current,
            start: "top 92%",
            end: "top 28%",
            scrub: 0.6,
          },
        },
      );
    },
    { scope: ref },
  );

  const svgStyle = flip ? { transform: "scaleX(-1)" } : undefined;

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-selva-figure
      className={`pointer-events-none absolute z-[1] hidden md:block ${className}`}
      style={{ color, width: size, height: size }}
    >
      <svg viewBox="0 0 100 100" width={size} height={size} style={svgStyle} focusable="false">
        {/* opacity en el <g> y no stroke/fill-opacity por path: las figuras se
            arman con partes superpuestas (cuerpo, patas, cola…) y la opacidad
            por elemento las compone dos veces, marcando costuras */}
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth={1.3}
          opacity={0.45}
          strokeLinejoin="round"
        >
          <Figure kind={kind} />
        </g>
      </svg>
      <div
        ref={fillRef}
        data-figure-fill
        className="absolute inset-0"
        style={{ clipPath: "inset(100% 0 0 0)" }}
      >
        <svg viewBox="0 0 100 100" width={size} height={size} style={svgStyle} focusable="false">
          <g fill="currentColor" opacity={0.88} stroke="none">
            <Figure kind={kind} />
          </g>
        </svg>
      </div>
    </div>
  );
}
