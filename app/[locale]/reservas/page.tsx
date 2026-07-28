import { Suspense } from "react";
import { redirect } from "next/navigation";
import { setRequestLocale, getTranslations } from "next-intl/server";
import { routing } from "@/lib/i18n/routing";
import { ReservaFlow } from "@/components/reservas/ReservaFlow";
import { isWhatsAppBookingMode } from "@/lib/booking-mode";
import { getBookingMode, isTestUnitEnabled } from "@/lib/site-settings.server";
import { getRateSettings } from "@/lib/reservation/rate-settings.server";
import { allowsTestUnit } from "@/lib/reservation/test-unit";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    title: `Reservas — Aruma Lodge`,
    description: t("description"),
    alternates: {
      languages: {
        es: "/es/reservas",
        en: "/en/reservas",
        pt: "/pt/reservas",
      },
    },
  };
}

export default async function ReservasPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const sp = await searchParams;
  const allowTestUnit = allowsTestUnit(sp.unit, await isTestUnitEnabled());

  // Reservas online pausadas: el checkout deriva a tarifas (reserva vía WhatsApp).
  //
  // Salvo que este request pida explícitamente la unidad de prueba (?unit=prueba)
  // Y el toggle esté encendido: ese es el único camino para correr el test con el
  // sitio cerrado al público. Cualquier otro request — incluida la unidad de
  // prueba con el toggle apagado, o una unidad real con el toggle encendido —
  // sigue derivando a /tarifas acá mismo.
  if (!allowTestUnit && isWhatsAppBookingMode(await getBookingMode())) {
    redirect(`/${locale}/tarifas`);
  }

  const settings = await getRateSettings();

  return (
    <main>
      <Suspense fallback={null}>
        <ReservaFlow settings={settings} allowTestUnit={allowTestUnit} />
      </Suspense>
    </main>
  );
}
