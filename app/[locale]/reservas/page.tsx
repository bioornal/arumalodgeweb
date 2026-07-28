import { Suspense } from "react";
import { redirect } from "next/navigation";
import { setRequestLocale, getTranslations } from "next-intl/server";
import { routing } from "@/lib/i18n/routing";
import { ReservaFlow } from "@/components/reservas/ReservaFlow";
import { isWhatsAppBookingMode } from "@/lib/booking-mode";
import { getBookingMode, isTestUnitEnabled } from "@/lib/site-settings.server";
import { getRateSettings } from "@/lib/reservation/rate-settings.server";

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
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const allowTestUnit = await isTestUnitEnabled();

  // Reservas online pausadas: el checkout deriva a tarifas (reserva vía WhatsApp).
  //
  // Salvo que la unidad de prueba esté habilitada: en ese caso la página tiene
  // que renderizar igual, porque es el único camino para correr el test con el
  // sitio cerrado al público. Quien no traiga ?unit=prueba en la URL igual se
  // topa con el guard de ReservaFlow, que lo manda a /tarifas.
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
