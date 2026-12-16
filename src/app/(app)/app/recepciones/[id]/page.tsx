import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlateBadge } from "@/components/domain/plate-badge";
import { LiveRefresh } from "@/components/live/live";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { PageHeader } from "@/components/ui/page-header";
import { promisedShown, receptionNumber } from "@/lib/acceptance";
import { plateShown } from "@/lib/customer-display";
import { LAST_STEP } from "@/lib/reception";
import { requireShopSession } from "@/server/auth/session";
import { receptionById } from "@/server/modules/receptions/receptions";
import { liveSince, topics } from "@/shared/live";
import { Heading, Row } from "../../clientes/parts";
import { ownerName } from "../../recibir/parts";
import { Recorded } from "../../recibir/Recorded";

export const metadata: Metadata = {
  title: "Recepción",
  robots: { index: false },
};
export const instant = false;

const zone = { timeZone: "America/Costa_Rica" } as const;
const whenOf = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  dateStyle: "long",
  timeStyle: "short",
});
// «1:51 a. m.» kept on one line; a sentence ends once, as the hour already ends with a period.
const whenShown = (d: Date) =>
  whenOf.format(d).replace(/ (?=[ap]\.)/, "\u00a0");
const ended = (s: string) => (s.endsWith(".") ? s : `${s}.`);

const link =
  "inline-flex min-h-tap items-center justify-self-start font-bold break-words underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus";

// A received reception (F2-H): what was recorded, the promise and the acceptance, read only, for every member (R12); contacts for the roles that see them.
export default async function Page({
  params,
}: PageProps<"/app/recepciones/[id]">) {
  await connection();
  const read = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const r = await receptionById(ctx, id);
  if (!r) return <NotFoundHere />;
  const plate = plateShown(r.vehicle.plate, r.vehicle.noPlate);
  const accepted = r.accepted;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Its vehicle's line, and its customer's erasure, which empties the copies; every member hears the customers' topic. */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={read}
        ids={r.owner.id ? [r.vehicle.id, r.owner.id] : [r.vehicle.id]}
      />
      <PageHeader
        back={{ href: "/app", label: "Inicio" }}
        title={
          <span className="numeric">Recepción {receptionNumber(r.number)}</span>
        }
        lead={ended(`Recibido el ${whenShown(r.receivedAt)}`)}
      />
      <div className="grid items-start gap-8 lg:grid-cols-[24rem_minmax(0,1fr)] lg:gap-10">
        <section aria-labelledby="entrega" className="grid gap-4">
          <Heading id="entrega">Entrega</Heading>
          <div className="overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
            <dl className="divide-y-2 divide-border-subtle">
              <Row term="Se lo prometió para">
                <span className="numeric text-app-field font-bold">
                  {promisedShown(r.promisedAt, new Date())}
                </span>
              </Row>
              <Row term="Vehículo">
                <Link
                  href={`/app/vehiculos/${r.vehicle.id}`}
                  className="inline-flex min-h-tap items-center gap-3 rounded-control focus-visible:outline-3 focus-visible:outline-focus"
                >
                  <PlateBadge size="sm" plate={plate} />
                  <span className="font-semibold break-words underline underline-offset-4">
                    {r.vehicle.line}
                  </span>
                </Link>
              </Row>
              <Row term="Cliente">
                {r.owner.name ? (
                  <Link href={`/app/clientes/${r.owner.id}`} className={link}>
                    {r.owner.name}
                  </Link>
                ) : (
                  <span className="font-semibold">{ownerName(r.owner)}</span>
                )}
              </Row>
              <Row term="Aceptación">
                <span className="numeric break-words">
                  {ended(
                    [
                      accepted.by
                        ? `${accepted.by} aceptó en el mostrador`
                        : "El cliente aceptó en el mostrador",
                      accepted.staff && `, con ${accepted.staff}`,
                      accepted.at && `, el ${whenShown(accepted.at)}`,
                    ]
                      .filter(Boolean)
                      .join(""),
                  )}
                </span>
              </Row>
            </dl>
            <figure className="grid gap-1.5 border-t-2 border-border-subtle bg-surface-paper px-5 py-4">
              <figcaption className="text-app-label text-ink-muted">
                Lo que aceptó, versión{" "}
                <span className="numeric">{accepted.version}</span>
              </figcaption>
              <blockquote className="break-words">{accepted.text}</blockquote>
            </figure>
          </div>
        </section>
        <section aria-labelledby="anotado" className="grid gap-4">
          <Heading id="anotado">Lo anotado</Heading>
          <Recorded shown={{ ...r, step: LAST_STEP }} />
        </section>
      </div>
    </div>
  );
}
