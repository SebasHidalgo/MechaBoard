import {
  DownloadSimple,
  EyeSlash,
  LockKey,
  Trash,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { LiveRefresh } from "@/components/live/live";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Region, RegionTitle } from "@/components/ui/region";
import { orderHref, orderNumber } from "@/lib/orders";
import { erasureLines, erasureStays } from "@/lib/erasure";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { requireShopSession } from "@/server/auth/session";
import { erasureOf } from "@/server/modules/customers/customers";
import { can } from "@/shared/permissions";
import { liveSince, topics } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { EraseForm } from "../../EraseForm";

export const metadata: Metadata = {
  title: "Borrar cliente",
  robots: { index: false },
};
export const instant = false;

// Erasing a customer (F2-K, R16): the owner's alone; the page says what goes, what stays and until when, before asking for the name.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/clientes/[id]/borrar">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const back = { href: `/app/clientes/${id}`, label: "Cliente" };
  if (!can(ctx.role, { action: "eraseCustomer" }))
    return (
      <Closed
        shown={<ShopShown shopId={ctx.shopId} />}
        back={back}
        title={`Borrar un cliente es para el ${roleName("owner")}`}
      >
        Si el cliente pidió que borren sus datos, avísele al {roleName("owner")}
        .
      </Closed>
    );
  const c = await erasureOf(ctx, id);
  if (!c) return <NotFoundHere />;
  if (c.erased || c.name === null)
    return (
      <Closed
        shown={<ShopShown shopId={ctx.shopId} />}
        back={back}
        title="Los datos de este cliente ya se borraron"
      >
        Su página dice cuándo. Sus vehículos y sus recepciones quedan, sin
        nombre.
      </Closed>
    );
  // Their vehicle is in the shop (docs/f3.md, R8): nobody to call about it once erased.
  if (c.order)
    return (
      <Closed
        shown={
          <>
            <ShopShown shopId={ctx.shopId} />
            <LiveRefresh
              topic={topics.customers(ctx.shopId)}
              since={since}
              ids={c.vehicleInShop ? [c.id, c.vehicleInShop] : [c.id]}
            />
          </>
        }
        back={back}
        lead={c.name}
        title="Este cliente tiene un vehículo en el taller"
        to={{
          href: orderHref(c.order.id),
          label: `Ver la orden ${orderNumber(c.order.number)}`,
        }}
      >
        <span className="numeric">
          Está en la orden {orderNumber(c.order.number)}. Cuando se entregue, o
          si se anula su recepción, podrá borrar sus datos.
        </span>
      </Closed>
    );
  const { goes, kept, stays } = erasureLines(c);
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        ids={[c.id]}
      />
      <PageHeader back={back} title="Borrar cliente" lead={c.name} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-10">
        <div className="grid gap-4">
          <Part icon={Trash} title="Se borra de una vez" lines={goes} />
          {kept.length > 0 && (
            <Part
              icon={LockKey}
              title="Queda guardado aparte, como respaldo"
              lines={kept}
            />
          )}
          <Part icon={EyeSlash} title="Queda sin nombre" lines={stays} />
        </div>
        <div className="grid grid-cols-1 gap-6 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6">
          <Notice tone="danger" title="No se puede deshacer">
            Si lo borra por error, hay que agregarlo de nuevo, como un cliente
            nuevo.
          </Notice>
          <div className="grid gap-3">
            <p>
              Si el cliente quiere una copia de lo que el taller tiene de él,
              descárguela antes: después ya no se puede.
            </p>
            <a
              href={`/app/clientes/${c.id}/exportar`}
              download
              className={buttonVariants({
                variant: "outline",
                className: "w-full",
              })}
            >
              <DownloadSimple aria-hidden="true" weight="bold" />
              Descargar sus datos
            </a>
          </div>
          <KeptForm
            owner={`${ctx.profileId}:${ctx.shopId}`}
            name="borrar"
            answer={await carriedAnswer(await searchParams)}
          >
            <EraseForm
              shopId={ctx.shopId}
              customerId={c.id}
              name={c.name}
              stays={erasureStays(c)}
              formToken={newFormToken()}
              cancelHref={back.href}
            />
          </KeptForm>
        </div>
      </div>
    </div>
  );
}

function Part({
  icon: Icon,
  title,
  lines,
}: {
  icon: Icon;
  title: string;
  lines: string[];
}) {
  return (
    <Region className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
      <div className="flex items-center gap-3 border-b-2 border-border-strong bg-surface-paper px-4 py-3 sm:px-5">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-pill bg-surface-inverse text-ink-inverse"
        >
          <Icon weight="bold" className="size-5" />
        </span>
        <RegionTitle className="font-display text-app-title font-extrabold">
          {title}
        </RegionTitle>
      </div>
      <ul className="divide-y-2 divide-border-subtle">
        {lines.map((line) => (
          <li key={line} className="px-4 py-3 numeric sm:px-5">
            {line}
          </li>
        ))}
      </ul>
    </Region>
  );
}

// Why nothing is erased here: the page's own state (R12, R16).
function Closed({
  shown,
  back,
  lead,
  title,
  to = { href: back.href, label: "Ver el cliente" },
  children,
}: {
  shown: React.ReactNode;
  back: { href: string; label: string };
  lead?: string;
  title: string;
  to?: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-8 md:gap-10">
      {shown}
      <PageHeader back={back} title="Borrar cliente" lead={lead} />
      <div className="grid max-w-2xl justify-items-start gap-5">
        <Notice title={title}>{children}</Notice>
        <Link
          href={to.href}
          className={buttonVariants({
            variant: "ink",
            size: "lg",
            className: "w-full sm:w-auto",
          })}
        >
          {to.label}
        </Link>
      </div>
    </div>
  );
}
