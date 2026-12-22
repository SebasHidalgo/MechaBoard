import { CaretLeft } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { CustomerNotice } from "@/components/domain/customer-notice";
import { clientIp } from "@/server/ip";
import { gateOf } from "@/server/modules/receptions/link-access";
import { Limited, ShopHeader, Unavailable } from "../parts";

// The shop's notice to its customers (docs/f2.md, R14, F2-K), before any code: it names the shop alone, as the code's page does.
export const instant = false;

export const metadata: Metadata = {
  title: "Aviso de privacidad",
  description: null,
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default async function Page({ params }: PageProps<"/r/[token]/aviso">) {
  await connection();
  const { token } = await params;
  const g = await gateOf(token, clientIp(await headers()), undefined);
  if (g === "limit") return <Limited />;
  if (!g) return <Unavailable />;
  return (
    <div className="surface-app min-h-svh bg-surface">
      <ShopHeader name={g.shopName} phone={g.shopPhone} />
      <main className="mx-auto grid max-w-2xl grid-cols-1 gap-6 px-4 pt-4 pb-14 sm:px-8 sm:pt-6">
        <div className="grid grid-cols-1 justify-items-start gap-1">
          <a
            href={`/r/${token}`}
            className="inline-flex min-h-tap items-center gap-1 font-semibold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
          >
            <CaretLeft aria-hidden="true" weight="bold" className="size-4" />
            Volver
          </a>
          <h1 className="font-display text-app-hero font-extrabold">
            Aviso de privacidad
          </h1>
          <p className="max-w-full wrap-break-word text-ink-muted">
            Qué datos suyos guarda {g.shopName}, para qué y por cuánto tiempo.
          </p>
        </div>
        <CustomerNotice shop={{ name: g.shopName, phone: g.shopPhone }} />
      </main>
    </div>
  );
}
