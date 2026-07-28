"use client";

import { useActionState } from "react";
import { saveTestUnit } from "./actions";
import { TEST_UNIT_ID, TEST_UNIT_TOTAL } from "@/lib/reservation/test-unit";

/** Fechas del link de prueba: bien lejos, para no colisionar con nada real. */
function testLink(): string {
  const day = 24 * 60 * 60 * 1000;
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const checkIn = new Date(Date.now() + 365 * day);
  const checkOut = new Date(Date.now() + 366 * day);
  return `/es/reservas?unit=${TEST_UNIT_ID}&checkIn=${fmt(checkIn)}&checkOut=${fmt(checkOut)}&guests=2`;
}

export function TestUnitToggle({ current }: { current: boolean }) {
  const [state, action, pending] = useActionState(saveTestUnit, undefined);
  const link = testLink();

  return (
    <div style={card}>
      <h2 style={h2}>Unidad de prueba</h2>

      <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "18px 0" }}>
        <span
          style={{
            display: "inline-block",
            width: 10,
            height: 10,
            borderRadius: "50%",
            background: current ? "#b0741d" : "#8a8170",
          }}
        />
        <strong style={{ fontSize: 17 }}>
          {current ? "HABILITADA" : "Deshabilitada"}
        </strong>
      </div>

      <p style={hint}>
        Una unidad de alojamiento que no existe, para probar la cadena completa de
        una reserva pagada: cobro con tarjeta, evento en el calendario de prueba,
        fila en reservas, email al huésped y aviso al dueño. No aparece en el
        sitio, no está en el buscador ni en tarifas, y no bloquea disponibilidad
        de ninguna unidad real. Solo se llega por el link de acá abajo.
      </p>

      {current && (
        <div style={{ margin: "0 0 18px" }}>
          <p style={{ ...hint, margin: "0 0 6px" }}>Link del test (abrilo en incógnito):</p>
          <code
            style={{
              display: "block",
              padding: "10px 12px",
              background: "#F8F5F0",
              border: "1px solid #E7E0D4",
              borderRadius: 4,
              fontSize: 12,
              wordBreak: "break-all",
            }}
          >
            {link}
          </code>
          <p role="alert" style={{ ...hint, color: "#8a3b1d", margin: "10px 0 0" }}>
            ⚠ El cobro es real: se te van a debitar ${TEST_UNIT_TOTAL} de la tarjeta.
            Acordate de reembolsarlo desde el panel de Mercado Pago y de apagar
            este toggle cuando termines.
          </p>
        </div>
      )}

      <form action={action}>
        <input type="hidden" name="test_unit_enabled" value={current ? "0" : "1"} />
        <button
          type="submit"
          disabled={pending}
          onClick={(e) => {
            if (
              !current &&
              !confirm(
                `Vas a habilitar la unidad de prueba.\n\nQueda cobrable por tarjeta a $${TEST_UNIT_TOTAL} REALES para cualquiera que tenga el link. El resto del sitio no cambia.\n\n¿Seguro?`,
              )
            ) {
              e.preventDefault();
            }
          }}
          style={{
            padding: "13px 30px",
            background: pending ? "#8a8170" : current ? "#23362B" : "#b0741d",
            color: "#F8F5F0",
            border: "none",
            borderRadius: 3,
            cursor: pending ? "default" : "pointer",
            fontSize: 12.5,
            letterSpacing: ".1em",
            textTransform: "uppercase",
          }}
        >
          {pending ? "Guardando…" : current ? "Deshabilitar unidad de prueba" : "Habilitar unidad de prueba"}
        </button>
      </form>

      {state?.ok && (
        <p style={{ fontSize: 13, color: "#3f8f5f", marginTop: 14 }}>
          Guardado. Recargá esta página para ver el estado nuevo.
        </p>
      )}
      {state?.error && (
        <p role="alert" style={{ fontSize: 13, color: "#8a3b1d", marginTop: 14 }}>
          {state.error}
        </p>
      )}
    </div>
  );
}

const card: React.CSSProperties = {
  background: "#fff",
  border: "1px solid #E7E0D4",
  borderRadius: 8,
  padding: 24,
};

const h2: React.CSSProperties = {
  fontFamily: "'Cormorant Garamond', serif",
  fontWeight: 500,
  fontSize: 22,
  margin: 0,
};

const hint: React.CSSProperties = {
  fontSize: 12.5,
  color: "#6b665d",
  lineHeight: 1.6,
  margin: "0 0 16px",
};
