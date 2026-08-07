"use client";

import { useState, useEffect } from "react";
import { useTranslations, useLocale } from "next-intl";
import { format, differenceInCalendarDays } from "date-fns";
import { es as esLocale, enUS, ptBR } from "date-fns/locale";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";

import { Link } from "@/lib/i18n/navigation";
import type { Unit } from "@/lib/units";
import { isWhatsAppBookingMode, type BookingMode } from "@/lib/booking-mode";
import { waLink } from "@/lib/contact";
import { formatDateOnly } from "@/lib/reservation/booking";
import { getAvailability } from "@/lib/reservation/availability";
import { rangeHasBlocked, firstBlockedAfter } from "@/lib/reservation/range";
import type { UnitId } from "@/lib/reservation/reducer";

export function StickyBookingCard({
  unit,
  price,
  bookingMode,
}: {
  unit: Unit;
  price: number;
  bookingMode: BookingMode;
}) {
  const t = useTranslations("departamento");
  const tb = useTranslations("bookingBar");
  const ts = useTranslations("searchWidget");
  const tt = useTranslations("tarifas");
  const locale = useLocale();

  const dateFnsLocale =
    locale === "en" ? enUS : locale === "pt" ? ptBR : esLocale;

  const [checkIn, setCheckIn] = useState<Date | null>(null);
  const [checkOut, setCheckOut] = useState<Date | null>(null);
  const [guests, setGuests] = useState<number>(() => Math.min(2, unit.specs.guests));
  const [open, setOpen] = useState<null | "arrival" | "departure">(null);
  const [disabledDates, setDisabledDates] = useState<Date[]>([]);

  useEffect(() => {
    let active = true;
    const now = new Date();
    const nextYear = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
    getAvailability(unit.slug as UnitId, { from: now, to: nextYear }).then((res) => {
      if (active) setDisabledDates(res.disabledDates);
    });
    return () => {
      active = false;
    };
  }, [unit.slug]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function pickArrival(day: Date) {
    setCheckIn(day);
    setCheckOut(null);
    setOpen("departure");
  }

  function pickDeparture(day: Date) {
    if (!checkIn || day <= checkIn) return;
    // Guarda de último recurso. El calendario ya deshabilita todo lo que pase
    // del bloque ocupado, pero si la disponibilidad no llegó a cargar, el rango
    // igual no se acepta acá.
    if (rangeHasBlocked(checkIn, day, disabledDates)) return;
    setCheckOut(day);
    setOpen(null);
  }

  const nights =
    checkIn && checkOut ? differenceInCalendarDays(checkOut, checkIn) : 0;
  const totalAmount = nights > 0 ? nights * price : 0;

  // Tope de la salida: la primera fecha ocupada después de la llegada. Sin esto
  // el huésped elegía llegada antes del bloque y salida después, saltándoselo
  // por encima — las dos puntas están libres y el clic era válido en ambas.
  const maxCheckOut = checkIn ? firstBlockedAfter(checkIn, disabledDates) : null;

  // Rango inválido: solo puede venir de un estado viejo (p. ej. la
  // disponibilidad se cargó después de elegir). Bloquea el CTA.
  const rangeBlocked =
    checkIn !== null && checkOut !== null && rangeHasBlocked(checkIn, checkOut, disabledDates);

  const whatsappMode = isWhatsAppBookingMode(bookingMode);
  const ctaClass =
    "mt-[18px] block text-center bg-terracota text-marfil text-[12.5px] uppercase tracking-[.1em] px-4 py-4 rounded-[3px] no-underline transition-[background,transform] duration-300 hover:bg-terracota-hover hover:-translate-y-0.5 font-medium";

  const popoverClass =
    "fixed left-1/2 top-1/2 z-[70] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[#E7E0D4] bg-white p-3 shadow-[0_30px_70px_-45px_rgba(29,29,29,.5)] " +
    "sm:absolute sm:left-0 sm:top-[calc(100%+8px)] sm:bottom-auto sm:translate-x-0 sm:translate-y-0 sm:p-[18px]";

  const backdrop = (
    <div
      className="fixed inset-0 z-[60] bg-black/40 sm:hidden"
      onClick={() => setOpen(null)}
      aria-hidden="true"
    />
  );

  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    letterSpacing: ".2em",
    textTransform: "uppercase",
    color: "#9A7B4F",
  };

  const valueStyle: React.CSSProperties = {
    fontFamily: "'Cormorant Garamond', serif",
    fontSize: 21,
    color: "#1D1D1D",
    marginTop: 5,
  };

  const waText =
    checkIn && checkOut
      ? tt("waMessage", {
          unit: unit.name,
          checkIn: format(checkIn, "dd/MM/yyyy"),
          checkOut: format(checkOut, "dd/MM/yyyy"),
          guests,
        })
      : t("waBookMessage", { unit: unit.name });

  const bookingUrl =
    checkIn && checkOut
      ? `/reservas?unit=${unit.slug}&checkIn=${formatDateOnly(checkIn)}&checkOut=${formatDateOnly(checkOut)}&guests=${guests}`
      : `/reservas?unit=${unit.slug}`;

  return (
    <div className="lg:sticky lg:top-[108px]">
      <div
        className="bg-marfil rounded-[6px] border border-borde-claro p-7"
        style={{ boxShadow: "0 40px 80px -52px rgba(29,29,29,.5)" }}
      >
        {/* Price */}
        <div className="flex items-baseline gap-2">
          <span className="font-display text-[36px] text-carbon">
            ${new Intl.NumberFormat("es-AR").format(price)}
          </span>
          <span className="text-[13px] text-muted">{t("perNight")}</span>
        </div>

        {/* Dates + guests mini-grid */}
        <div className="relative mt-5">
          <div
            className="rounded-[4px] border border-[#E7E0D4] overflow-hidden grid grid-cols-2 gap-[1px]"
            style={{ background: "#E7E0D4" }}
          >
            {/* Llegada */}
            <button
              type="button"
              onClick={() => setOpen(open === "arrival" ? null : "arrival")}
              className="bg-white px-[18px] py-[15px] text-left border-none cursor-pointer hover:bg-[#FBF8F3] transition-colors"
            >
              <div style={labelStyle}>{tb("arrival")}</div>
              <div style={valueStyle}>
                {checkIn ? format(checkIn, "dd/MM/yyyy") : tb("select")}
              </div>
            </button>

            {/* Salida */}
            <button
              type="button"
              onClick={() => {
                if (!checkIn) {
                  setOpen("arrival");
                } else {
                  setOpen(open === "departure" ? null : "departure");
                }
              }}
              className="bg-white px-[18px] py-[15px] text-left border-none cursor-pointer hover:bg-[#FBF8F3] transition-colors"
            >
              <div style={labelStyle}>{tb("departure")}</div>
              <div style={valueStyle}>
                {checkOut ? format(checkOut, "dd/MM/yyyy") : tb("select")}
              </div>
            </button>

            {/* Huéspedes — full width */}
            <div className="bg-white px-[18px] py-[15px] border-t border-[#E7E0D4] col-span-2">
              <div style={labelStyle}>{tb("guests")}</div>
              <div className="flex items-center justify-between" style={{ marginTop: 5 }}>
                <span style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 21, color: "#1D1D1D" }}>
                  {guests} {guests === 1 ? ts("guest") : ts("guestsPlural")}
                </span>
                <div className="flex items-center gap-[10px]">
                  <button
                    type="button"
                    aria-label="−"
                    onClick={(e) => {
                      e.stopPropagation();
                      setGuests((g) => Math.max(1, g - 1));
                    }}
                    disabled={guests <= 1}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: "50%",
                      border: "1px solid #c9bfae",
                      background: "#fff",
                      cursor: guests <= 1 ? "not-allowed" : "pointer",
                      opacity: guests <= 1 ? 0.4 : 1,
                      fontSize: 17,
                      color: "#1D1D1D",
                      lineHeight: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    aria-label="+"
                    onClick={(e) => {
                      e.stopPropagation();
                      setGuests((g) => Math.min(unit.specs.guests, g + 1));
                    }}
                    disabled={guests >= unit.specs.guests}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: "50%",
                      border: "1px solid #c9bfae",
                      background: "#fff",
                      cursor: guests >= unit.specs.guests ? "not-allowed" : "pointer",
                      opacity: guests >= unit.specs.guests ? 0.4 : 1,
                      fontSize: 17,
                      color: "#1D1D1D",
                      lineHeight: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Calendario Popover */}
          {open === "arrival" && (
            <>
              {backdrop}
              <div
                className={popoverClass}
                onClick={(e) => e.stopPropagation()}
              >
                <DayPicker
                  locale={dateFnsLocale}
                  defaultMonth={checkIn ?? new Date()}
                  weekStartsOn={1}
                  disabled={[{ before: new Date() }, ...disabledDates]}
                  modifiers={{ picked: checkIn ? [checkIn] : [], ocupado: disabledDates }}
                  modifiersClassNames={{ picked: "rdp-aruma-end", ocupado: "rdp-aruma-ocupado" }}
                  onDayClick={pickArrival}
                />
              </div>
            </>
          )}

          {open === "departure" && checkIn && (
            <>
              {backdrop}
              <div
                className={popoverClass}
                onClick={(e) => e.stopPropagation()}
              >
                <DayPicker
                  locale={dateFnsLocale}
                  defaultMonth={checkIn}
                  weekStartsOn={1}
                  disabled={[
                    { before: checkIn },
                    // Todo lo posterior a la primera noche ocupada queda fuera:
                    // así el bloque no se puede saltar.
                    ...(maxCheckOut ? [{ after: maxCheckOut }] : []),
                    // Esa primera noche ocupada SÍ queda elegible como salida:
                    // las fechas de la API son NOCHES y el check-out es
                    // exclusivo, así que irse el día que entra el próximo
                    // huésped no pisa nada. Es el turnover, y el servidor lo
                    // acepta; excluirlo perdería una noche vendible.
                    ...disabledDates.filter(
                      (d) => !maxCheckOut || d.getTime() !== maxCheckOut.getTime(),
                    ),
                  ]}
                  modifiers={{ picked: checkOut ? [checkOut] : [], ocupado: disabledDates }}
                  modifiersClassNames={{ picked: "rdp-aruma-end", ocupado: "rdp-aruma-ocupado" }}
                  onDayClick={pickDeparture}
                />
              </div>
            </>
          )}
        </div>

        {/* Desglose si hay noches seleccionadas */}
        {nights > 0 && (
          <div className="mt-3 p-3 rounded-[4px] bg-[#F1ECE3] border border-[#E7E0D4] flex items-center justify-between text-[13.5px]">
            <span className="text-muted font-sans">
              ${new Intl.NumberFormat("es-AR").format(price)} × {nights}{" "}
              {nights === 1 ? "noche" : "noches"}
            </span>
            <span className="font-display text-[18px] text-carbon font-medium">
              ${new Intl.NumberFormat("es-AR").format(totalAmount)}
            </span>
          </div>
        )}

        {/* Rango no disponible: se avisa acá y no en el checkout, después de
            que el huésped cargó sus datos y la tarjeta. El servidor igual
            responde 409 (fail-closed), pero eso es la red, no la puerta. */}
        {rangeBlocked && (
          <div
            role="alert"
            className="mt-[14px] rounded-[4px] border border-[#e0b9a6] bg-[#f7e9e2] px-4 py-3 text-[12.5px] leading-relaxed text-[#8a3b1d]"
          >
            {t("rangeUnavailable")}
          </div>
        )}

        {/* Book CTA */}
        {whatsappMode ? (
          <a
            href={waLink(waText)}
            target="_blank"
            rel="noopener"
            className={ctaClass}
          >
            {t("bookCtaWhatsApp")}
          </a>
        ) : rangeBlocked ? (
          <span
            aria-disabled="true"
            className={ctaClass.replace("bg-terracota", "bg-[#d8cdbd]") + " cursor-not-allowed"}
          >
            {t("bookCta")}
          </span>
        ) : (
          <Link href={bookingUrl} className={ctaClass}>
            {t("bookCta")}
          </Link>
        )}

        {/* Note */}
        <div className="mt-[14px] text-center text-[12px] text-muted">
          {whatsappMode ? t("waBookNote") : t("bookNote")}
        </div>

        {/* WhatsApp link */}
        <div className="mt-[18px] pt-[18px] border-t border-[#E7E0D4] flex items-center justify-center gap-[10px]">
          <a
            href={waLink(waText)}
            target="_blank"
            rel="noopener"
            className="text-[13px] text-selva font-semibold no-underline border-b border-[#b9c6bc] pb-[2px] transition-colors duration-[250ms] hover:text-whatsapp"
          >
            {t("whatsappLink")} →
          </a>
        </div>
      </div>
    </div>
  );
}
