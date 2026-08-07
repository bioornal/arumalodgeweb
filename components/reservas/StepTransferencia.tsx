"use client";

import { useRef, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import type { State } from "@/lib/reservation/reducer";
import { createTransferReservation } from "@/lib/reservation/transfer";
import { formatDateOnly } from "@/lib/reservation/booking";
import type { RateSettings } from "@/lib/reservation/rate-settings";
import { computeNights } from "@/lib/reservation/pricing";
import { checkoutTotal, checkoutSavings } from "@/lib/reservation/test-unit";
import { BANK_DETAILS, bankDetailsConfigured } from "@/lib/site";
import { ACCEPT_ATTR, MAX_BYTES, isAllowedMime, formatBytes } from "@/lib/reservation/comprobante";

interface Props {
  state: State;
  settings: RateSettings;
  onPending: (code: string) => void;
}

export function StepTransferencia({ state, settings, onPending }: Props) {
  const t = useTranslations("reservas");
  const locale = useLocale();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  /**
   * Valida en el cliente con los MISMOS límites que aplica el servidor
   * (lib/reservation/comprobante.ts es la fuente única). Sin esto, un archivo
   * de 20 MB se subía entero para que el POST lo rechazara al final del paso.
   */
  const pickFile = (f: File | null) => {
    if (!f) { setFile(null); return; }
    if (!isAllowedMime(f.type)) {
      setFile(null);
      setError(t("transferFileBadType"));
      return;
    }
    if (f.size > MAX_BYTES) {
      setFile(null);
      setError(t("transferFileTooBig", { size: formatBytes(f.size) }));
      return;
    }
    setError(null);
    setFile(f);
  };

  const nights = computeNights(state.checkIn!, state.checkOut!);
  // Total del método TRANSFERENCIA (más barato que el precio de lista).
  const total = checkoutTotal(settings, "transfer", state.unitId, nights);
  const savings = checkoutSavings(settings, state.unitId, nights);
  const money = (n: number) => `$${new Intl.NumberFormat("es-AR").format(n)}`;

  const submit = async () => {
    if (!file) { setError(t("transferMissingFile")); return; }
    setError(null);
    setProcessing(true);
    const res = await createTransferReservation({
      unitId: state.unitId,
      checkIn: formatDateOnly(state.checkIn!),
      checkOut: formatDateOnly(state.checkOut!),
      guests: state.guests,
      firstName: state.firstName,
      lastName: state.lastName,
      email: state.email,
      phone: state.phone,
      file,
      locale: locale as "es" | "en" | "pt",
    });
    setProcessing(false);
    if (res.status === "pending") return onPending(res.code);
    setError(res.error === "conflict" ? t("errConflict") : t("transferErrorServer"));
  };

  const row: React.CSSProperties = {
    display: "flex", justifyContent: "space-between", gap: 16,
    padding: "11px 0", borderBottom: "1px solid #ece5d8", fontSize: 14,
  };

  if (!bankDetailsConfigured()) {
    return (
      <div style={{ padding: 24, background: "#FBF3EC", border: "1px solid #E0C9B4", borderRadius: 6 }}>
        <p style={{ margin: 0, fontSize: 14, color: "#8a3b1d", lineHeight: 1.7 }}>
          El pago por transferencia no está disponible en este momento. Elegí pagar con
          tarjeta, o escribinos por WhatsApp y coordinamos la reserva.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontWeight: 500, fontSize: 26, margin: "0 0 6px" }}>
        {t("transferTitle")}
      </h3>
      <p style={{ fontSize: 13, color: "#6b665d", margin: "0 0 22px", lineHeight: 1.6 }}>
        {t("transferIntro")}
      </p>

      <div style={{ background: "#fbf8f2", border: "1px solid #ece5d8", borderRadius: 6, padding: "6px 18px", marginBottom: 22 }}>
        <div style={row}><span style={{ color: "#6b665d" }}>{t("transferAlias")}</span><strong>{BANK_DETAILS.alias}</strong></div>
        <div style={row}><span style={{ color: "#6b665d" }}>{t("transferCbu")}</span><strong>{BANK_DETAILS.cbu}</strong></div>
        <div style={row}><span style={{ color: "#6b665d" }}>{t("transferHolder")}</span><strong>{BANK_DETAILS.holder}</strong></div>
        <div style={{ ...row, borderBottom: "none" }}><span style={{ color: "#6b665d" }}>{t("transferAmount")}</span><strong>{money(total)}</strong></div>
      </div>

      {savings > 0 && (
        <p style={{ fontSize: 12.5, color: "#2f5d33", margin: "-12px 0 22px" }}>
          {t("transferSaves", { amount: money(savings) })}
        </p>
      )}

      <div style={{ fontSize: 13, color: "#6b665d", marginBottom: 8 }}>{t("transferUpload")}</div>

      {/* El input nativo queda oculto pero accesible (no `display:none`, que lo
          saca del foco por teclado): el <label> asociado es el control visible.
          Antes se mostraba el input crudo del navegador y, en una pantalla donde
          todo lo demás está diseñado, se leía como texto muerto — el huésped no
          encontraba cómo adjuntar. */}
      <input
        ref={inputRef}
        id="comprobante"
        type="file"
        accept={ACCEPT_ATTR}
        onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        style={{
          position: "absolute", width: 1, height: 1, padding: 0, margin: -1,
          overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", border: 0,
        }}
      />

      {file ? (
        <div style={{
          display: "flex", alignItems: "center", gap: 12, marginBottom: 20,
          padding: "14px 16px", borderRadius: 6,
          border: "1px solid #cfe0cf", background: "#f2f7f2",
        }}>
          <span aria-hidden="true" style={{ fontSize: 18, color: "#2f5d33", lineHeight: 1 }}>✓</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{
              display: "block", fontSize: 13.5, color: "#23362B", fontWeight: 600,
              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}>
              {file.name}
            </span>
            <span style={{ display: "block", fontSize: 12, color: "#6b665d", marginTop: 2 }}>
              {formatBytes(file.size)}
            </span>
          </span>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            style={{
              flexShrink: 0, background: "none", border: "none", cursor: "pointer",
              fontFamily: "'Manrope', sans-serif", fontSize: 12.5, color: "#A04B2A",
              textDecoration: "underline", padding: 4,
            }}
          >
            {t("transferChangeFile")}
          </button>
        </div>
      ) : (
        <label
          htmlFor="comprobante"
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            gap: 10, marginBottom: 20, padding: "22px 16px", cursor: "pointer",
            border: "1.5px dashed #c8bda8", borderRadius: 6, background: "#fbf8f2",
            textAlign: "center",
          }}
        >
          <span aria-hidden="true" style={{ fontSize: 17, color: "#9A7B4F", lineHeight: 1 }}>↑</span>
          <span>
            <span style={{
              display: "block", fontFamily: "'Manrope', sans-serif", fontSize: 13.5,
              color: "#23362B", fontWeight: 600, textDecoration: "underline",
            }}>
              {t("transferPickFile")}
            </span>
            <span style={{ display: "block", fontSize: 12, color: "#6b665d", marginTop: 3 }}>
              {t("transferPickHint")}
            </span>
          </span>
        </label>
      )}

      <button
        type="button"
        onClick={submit}
        disabled={processing}
        style={{
          display: "block", width: "100%", background: processing ? "#d8cdbd" : "#23362B",
          color: "#F8F5F0", border: "none", cursor: processing ? "not-allowed" : "pointer",
          fontFamily: "'Manrope', sans-serif", fontSize: 12.5, letterSpacing: ".1em",
          textTransform: "uppercase", padding: "15px 30px", borderRadius: 3,
        }}
      >
        {processing ? t("transferProcessing") : t("transferSubmit")}
      </button>

      {error && (
        <div role="alert" style={{ marginTop: 18, padding: "12px 16px", borderRadius: 6,
          background: "#f7e9e2", border: "1px solid #e0b9a6", color: "#8a3b1d", fontSize: 13 }}>
          {error}
        </div>
      )}
    </div>
  );
}
