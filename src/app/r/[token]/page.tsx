import {
  CalendarBlank,
  Hourglass,
  Phone,
  Prohibit,
  SignOut,
  WhatsappLogo,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { PlateBadge } from "@/components/domain/plate-badge";
import { VehicleDrawing } from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Notice } from "@/components/ui/notice";
import { PhotoLink, PhotoViewer } from "@/components/ui/photo-viewer";
import {
  ACCEPTED_BY_MAX,
  crDay,
  estimateShown,
  receptionNumber,
} from "@/lib/acceptance";
import { belongingShown, storedBelongings } from "@/lib/belongings";
import { atStart, dayLong } from "@/lib/calendar";
import { ended, momentShown } from "@/lib/corrections";
import { plateShown, vehicleLine, whatsappLink } from "@/lib/customer-display";
import {
  type Drawing,
  DRAWINGS,
  drawingOf,
  kindLabel,
  storedDamages,
  zoneLabel,
} from "@/lib/damage";
import { inStepOrder, photoName } from "@/lib/photos";
import { FUEL_LEVELS, kmShown } from "@/lib/reception";
import { cn } from "@/lib/utils";
import { newFormToken } from "@/server/actions/once";
import { clientIp } from "@/server/ip";
import {
  type Gate as GateState,
  gateOf,
  SESSION_COOKIE,
} from "@/server/modules/receptions/link-access";
import { type Receipt, receiptOf } from "@/server/modules/receptions/links";
import { acceptReceiptAction, leaveLinkAction } from "./actions";
import { CODE_ANSWERS, CodeAsk, CodeNotices, type CodeSaid } from "./CodeAsk";
import { Gate } from "./Gate";
import { NameInput } from "./KeptInput";
import { PageForm } from "./PageForm";
import {
  Block,
  Limited,
  ShopContact,
  ShopFooter,
  ShopHeader,
  Unavailable,
} from "./parts";
import { SubmitButton } from "./SubmitButton";

// What the customer opens from their link (docs/f2.md, R10, F2-J): signed out, drawn whole on the server so it reads without scripts; F2-J3: «Acepto» while it waits for them, a plain form too; F2-J4: only within a session after a code by email; F2-J5: «Acepto» only with a code of the last 30 minutes, asked where it is.
export const instant = false;

// The link, the request's IP and this browser's session cookie, for the link's path alone.
const visit = async (params: PageProps<"/r/[token]">["params"]) => ({
  token: (await params).token,
  ip: clientIp(await headers()),
  session: (await cookies()).get(SESSION_COOKIE)?.value,
});

const metadata: Metadata = {
  title: "Comprobante",
  description: null,
  robots: { index: false, follow: false },
  // Never to another site; a no-referrer page posts its «Acepto» with Origin: null, which Next refuses.
  referrer: "same-origin",
};
// The preview a chat draws says the shop alone (R10): no plate, no name; it never sends a code.
export async function generateMetadata(
  props: PageProps<"/r/[token]">,
): Promise<Metadata> {
  await connection();
  const v = await visit(props.params);
  const g = await gateOf(v.token, v.ip, v.session);
  const title =
    g && g !== "limit" ? `Recepción en ${g.shopName}` : "Comprobante";
  return { ...metadata, openGraph: { title, type: "website" } };
}

// «Acepto»'s answer, by its code in the address; each shown only when the page's own state agrees.
const ANSWERS = [
  "aceptada",
  "ya",
  "nombre",
  "cambio",
  "renovar",
  "error",
] as const;
type Said = (typeof ANSWERS)[number];

export default async function Page({
  params,
  searchParams,
}: PageProps<"/r/[token]">) {
  await connection();
  const v = await visit(params);
  const g = await gateOf(v.token, v.ip, v.session);
  if (g === "limit") return <Limited />;
  // In the page, not notFound(): after the prerendered shell that would leave the page blank without scripts.
  if (!g) return <Unavailable />;
  const q = await searchParams;
  // Nothing of the reception is read before the session: the gate's own facts alone (F2-J4).
  const r = g.session ? await receiptOf(v.token, v.ip, v.session) : null;
  if (r === "limit") return <Limited />;
  const code = CODE_ANSWERS.find((a) => a === q.codigo) ?? null;
  if (!r)
    return (
      <Gate
        g={g}
        token={v.token}
        said={code}
        // Only a wrong code's answer brings it back ticked: off by default.
        remember={(code === "mal" || code === "formato") && q.recordar === "1"}
        ended={q.acepto === "sesion"}
      />
    );
  const said = ANSWERS.find((a) => a === q.acepto) ?? null;
  return (
    <ReceiptPage
      r={r}
      g={g}
      token={v.token}
      said={said}
      code={code}
      stayed={q.salir === "error"}
    />
  );
}

function ReceiptPage({
  r,
  g,
  token,
  said,
  code,
  stayed,
}: {
  r: Receipt;
  g: GateState;
  token: string;
  said: Said | null;
  code: CodeSaid | null;
  // «Salir» failed before the scripts: the session is still open.
  stayed: boolean;
}) {
  const now = new Date();
  const voided = r.status === "voided";
  const pending = r.pending && !voided;
  const nameProblem =
    pending && said === "nombre"
      ? `Escriba su nombre completo, hasta ${ACCEPTED_BY_MAX} caracteres.`
      : null;
  const number = receptionNumber(r.number);
  const plate = plateShown(r.plate, r.no_plate);
  const drawing: Drawing =
    r.damage_drawing && Object.hasOwn(DRAWINGS, r.damage_drawing)
      ? (r.damage_drawing as Drawing)
      : drawingOf(r.vehicle_type as Parameters<typeof drawingOf>[0]);
  const damages = storedDamages(r.damages, drawing) ?? [];
  const belongings = storedBelongings(r.belongings) ?? [];
  const fuel = FUEL_LEVELS.find((f) => f.value === r.fuel);
  const photos = inStepOrder(r.photos);
  const href = (id: string) => `/r/${token}/fotos/${id}`;
  const corrected = (part: string) =>
    r.corrected[part] ? (
      <p className="numeric text-app-label text-ink-muted">
        {ended(`Corregido el ${momentShown(new Date(r.corrected[part]))}`)}
      </p>
    ) : null;
  const askShop = `Hola, le escribo por la recepción ${number}${r.no_plate ? "" : ` (placa ${plate})`}.`;
  const failed = (
    <Notice tone="danger" title="No se pudo enviar su aceptación">
      Intente de nuevo. Si sigue sin poder, llame o escriba al taller.
    </Notice>
  );
  const notLeft = (
    <Notice tone="danger" title="No se pudo salir" className="text-ink">
      Su sesión sigue abierta. Intente de nuevo.
    </Notice>
  );
  return (
    <div className="surface-app min-h-svh bg-surface">
      <ShopHeader name={r.shop_name} phone={r.shop_phone}>
        {/* «Salir»: the session ends now, here and in the database (F2-J4). */}
        <PageForm
          action={leaveLinkAction}
          failed={notLeft}
          className="grid justify-items-end gap-2"
        >
          <input type="hidden" name="token" value={token} />
          <button
            type="submit"
            className="inline-flex min-h-tap items-center gap-2 rounded-pill border-2 border-ink-inverse-muted px-4 font-bold text-ink-inverse hover:bg-surface-inverse-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <SignOut aria-hidden="true" weight="bold" className="size-5" />
            Salir
          </button>
        </PageForm>
      </ShopHeader>
      <main className="mx-auto grid max-w-2xl gap-8 px-4 pt-6 pb-14 sm:px-8 sm:pt-8">
        {/* A request's answer, where the page opens (F2-K); with the scripts a failure is said in its form. */}
        {stayed && notLeft}
        {said === "error" && pending && g.fresh && failed}
        {said === "cambio" && pending && (
          <Notice tone="warning" title="Cambió lo anotado">
            El taller lo cambió mientras usted lo revisaba: todavía no quedó
            aceptada. Revíselo de nuevo y, si está de acuerdo, acepte al final.
          </Notice>
        )}
        {said === "aceptada" && r.accepted_via === "link" && r.accepted_at && (
          <Notice tone="success" title="Listo: usted aceptó esta recepción">
            Quedó guardada con su nombre, la fecha y la hora. El taller ya lo
            ve.
          </Notice>
        )}
        {said === "ya" && r.accepted_at && (
          <Notice title="Esta recepción ya estaba aceptada">
            No hace falta aceptarla de nuevo.
          </Notice>
        )}
        {voided && (
          <Notice tone="danger" title="Queda solo para consulta">
            <span className="numeric">
              {r.voided_at
                ? ended(`El taller la anuló el ${momentShown(r.voided_at)}`)
                : "Si tiene dudas, llame al taller."}
            </span>
          </Notice>
        )}
        <section
          aria-labelledby="recepcion"
          className="grid gap-5 rounded-panel border-2 border-border-strong bg-surface-raised p-5 sm:p-7"
        >
          <div className="grid gap-1.5">
            <h1
              id="recepcion"
              className="flex flex-wrap items-center gap-x-4 gap-y-2 font-display text-app-hero font-extrabold"
            >
              Recibimos su vehículo
              {voided && (
                <Badge tone="error" tail={false} icon={Prohibit}>
                  Anulada
                </Badge>
              )}
              {pending && (
                <Badge tone="wait" tail={false} icon={Hourglass}>
                  Pendiente de aceptación
                </Badge>
              )}
            </h1>
            <p className="text-ink-muted">
              Recepción{" "}
              <span className="numeric font-bold text-ink">{number}</span> ·{" "}
              <span className="numeric">{momentShown(r.received_at)}</span>
            </p>
            {pending && (
              <p>
                Revise lo anotado y, si está de acuerdo,{" "}
                <a
                  href="#acepto"
                  className="font-bold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
                >
                  acéptelo al final
                </a>
                .
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 border-t-2 border-border-subtle pt-5">
            <PlateBadge plate={plate} size="md" />
            <p className="font-display text-app-heading font-extrabold wrap-break-word">
              {vehicleLine({
                make: r.make,
                model: r.model,
                year: r.year,
                color: r.color,
                type: r.vehicle_type,
              })}
            </p>
          </div>
          {!voided && (
            // The estimated date, set after the diagnosis (F2-J3): the latest, and when it was set.
            <div className="grid gap-1.5 rounded-control border-2 border-border-strong bg-surface-paper p-4">
              <p className="flex items-center gap-2 text-app-label font-bold">
                <CalendarBlank
                  aria-hidden="true"
                  weight="bold"
                  className="size-5"
                />
                Fecha estimada
              </p>
              {r.promised_at ? (
                <>
                  <p className="font-display numeric text-app-title font-extrabold">
                    {atStart(estimateShown(r.promised_at, now))}
                  </p>
                  {r.estimate_set_at && (
                    <p className="numeric text-app-label text-ink-muted">
                      {ended(
                        `Actualizada el ${momentShown(r.estimate_set_at)}`,
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-app-field font-semibold">
                  Se la informamos después del diagnóstico.
                </p>
              )}
            </div>
          )}
        </section>

        <Block id="reporte" title="Lo que usted nos dijo">
          <p className="text-app-field break-words whitespace-pre-line">
            {r.reported ?? "Nada anotado."}
          </p>
          {corrected("reported")}
        </Block>

        <Block id="lectura" title="Cómo lo recibimos">
          <dl className="grid gap-5 sm:grid-cols-2">
            <div className="grid content-start gap-1">
              <dt className="text-app-label font-semibold text-ink-muted">
                Kilometraje
              </dt>
              <dd className="numeric text-app-title font-bold">
                {r.odometer_km !== null
                  ? kmShown(r.odometer_km)
                  : r.odometer_unreadable
                    ? "No se pudo leer"
                    : "Nada anotado"}
              </dd>
            </div>
            <div className="grid content-start gap-1">
              <dt className="text-app-label font-semibold text-ink-muted">
                Combustible
              </dt>
              <dd className="grid gap-2">
                <span className="text-app-title font-bold">
                  {fuel
                    ? fuel.name
                    : r.fuel_unreadable
                      ? "No se pudo ver"
                      : "Nada anotado"}
                </span>
                {fuel && (
                  <span
                    aria-hidden="true"
                    className="grid max-w-60 grid-cols-4 overflow-hidden rounded-plate border-2 border-border-strong"
                  >
                    {[1, 2, 3, 4].map((q) => (
                      <span
                        key={q}
                        className={cn(
                          "h-5 border-l-2 border-border-strong first:border-l-0",
                          q <= fuel.value
                            ? "bg-surface-inverse"
                            : "bg-surface-raised",
                        )}
                      />
                    ))}
                  </span>
                )}
              </dd>
            </div>
          </dl>
          {corrected("reading")}
        </Block>

        <PhotoViewer
          photos={photos.map((p) => ({
            id: p.id,
            name: photoName(p),
            thumb: p.thumb,
            href: href(p.id),
          }))}
        >
          <div className="grid gap-8">
            <Block id="danos" title="Daños que ya tenía">
              {damages.length ? (
                <div className="grid items-start gap-5 sm:grid-cols-[13rem_minmax(0,1fr)]">
                  <VehicleDrawing
                    drawing={drawing}
                    marks={damages}
                    className="mx-auto w-full max-w-52"
                  />
                  <ol className="grid gap-2.5">
                    {damages.map((m, i) => {
                      const photo = photos.find(
                        (p) => p.slot === "damage" && p.zone === m.zone,
                      );
                      return (
                        <li key={m.zone} className="flex items-start gap-3">
                          <span
                            aria-hidden="true"
                            className="grid size-7 shrink-0 place-items-center rounded-pill bg-danger numeric text-app-label font-bold text-danger-ink"
                          >
                            {i + 1}
                          </span>
                          <span className="grid min-w-0 flex-1 gap-0.5 pt-0.5">
                            <span className="font-semibold break-words">
                              {zoneLabel(m.zone)}:{" "}
                              {kindLabel(m.kind).toLowerCase()}
                            </span>
                            {m.note && (
                              <span className="text-app-label break-words text-ink-muted">
                                {m.note}
                              </span>
                            )}
                          </span>
                          {photo && (
                            <PhotoLink
                              id={photo.id}
                              href={href(photo.id)}
                              label={`Abrir la foto: ${photoName(photo)}`}
                              className="block w-16 shrink-0 overflow-hidden rounded-plate border-2 border-border-strong bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                            >
                              <Thumb src={photo.thumb} />
                            </PhotoLink>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : (
                <p>Sin daños visibles al recibirlo.</p>
              )}
              {corrected("damages")}
            </Block>

            <Block id="pertenencias" title="Lo que dejó adentro">
              {belongings.length ? (
                <ul className="flex flex-wrap gap-2">
                  {belongings.map((b) => (
                    <li
                      key={b.item}
                      className="rounded-pill border-2 border-border-strong bg-surface-paper px-3 py-1 font-semibold"
                    >
                      {belongingShown(b)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No dejó nada adentro.</p>
              )}
              {r.belongings_note && (
                <p className="text-app-label break-words whitespace-pre-line text-ink-muted">
                  Nota: {r.belongings_note}
                </p>
              )}
              {corrected("belongings")}
            </Block>

            <Block id="fotos" title="Fotos al recibirlo">
              {photos.length ? (
                <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
                  {photos.map((p) => (
                    <li key={p.id} className="grid min-w-0 content-start gap-1">
                      <PhotoLink
                        id={p.id}
                        href={href(p.id)}
                        label={`Abrir la foto: ${photoName(p)}`}
                        className="block min-w-0 overflow-hidden rounded-control border-2 border-border-strong bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                      >
                        <Thumb src={p.thumb} />
                      </PhotoLink>
                      <span className="text-app-meta font-semibold break-words">
                        {photoName(p)}
                      </span>
                      {!p.seen && (
                        <span className="text-app-meta text-ink-muted">
                          Agregada después de aceptar
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="break-words whitespace-pre-line">
                  {r.photos_none_reason
                    ? `No se pudieron tomar fotos: ${r.photos_none_reason}`
                    : "Sin fotos."}
                </p>
              )}
            </Block>
          </div>
        </PhotoViewer>

        {pending ? (
          // Their «Acepto» (F2-J3): the text and its version, their name as their signature; no reject here, the shop's phone below.
          <Block id="acepto" title="Revise y acepte">
            {(g.fresh || !g.locked) && (
              <p>
                {g.fresh
                  ? "Si lo anotado está bien, escriba su nombre completo y toque «Acepto». Su nombre queda como su firma, con la fecha y la hora."
                  : "Si lo anotado está bien, confirme con un código nuevo que es usted. Después escriba su nombre completo y toque «Acepto»."}
              </p>
            )}
            <figure className="grid gap-1.5 rounded-control border-2 border-border-strong bg-surface-paper px-5 py-4">
              <figcaption className="text-app-label text-ink-muted">
                Texto que acepta, versión{" "}
                <span className="numeric">{r.terms_version}</span>
              </figcaption>
              <blockquote
                id="texto"
                className="break-words whitespace-pre-line"
              >
                {r.terms_text}
              </blockquote>
            </figure>
            {!g.fresh ? (
              <Renew
                g={g}
                token={token}
                code={code}
                tried={said === "renovar"}
              />
            ) : (
              <PageForm
                action={acceptReceiptAction}
                formToken={newFormToken()}
                failed={failed}
                className="grid gap-4"
              >
                <input type="hidden" name="token" value={token} />
                {/* What this page showed: changed meanwhile, the database asks to review it again. */}
                <input type="hidden" name="seen" value={r.seen} />
                <div id="firma" className="grid scroll-mt-28 gap-1.5">
                  <label htmlFor="nombre" className="text-app-label font-bold">
                    Su nombre completo
                  </label>
                  <NameInput
                    id="nombre"
                    name="name"
                    required
                    maxLength={ACCEPTED_BY_MAX}
                    autoComplete="name"
                    autoCapitalize="words"
                    aria-invalid={nameProblem ? true : undefined}
                    aria-describedby={
                      nameProblem ? "nombre-error texto" : "texto"
                    }
                    className="sm:max-w-md"
                  />
                  {nameProblem && (
                    <FieldError id="nombre-error">{nameProblem}</FieldError>
                  )}
                </div>
                <SubmitButton>Acepto</SubmitButton>
              </PageForm>
            )}
            <p className="text-app-label text-ink-muted">
              ¿Algo no está bien? No acepte:{" "}
              <a
                href="#dudas"
                className="font-bold text-ink underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
              >
                llame o escriba al taller
              </a>
              .
            </p>
          </Block>
        ) : (
          r.accepted_at && (
            <Block id="acepto" title="Lo que aceptó">
              <p className="numeric">
                {ended(
                  `${r.accepted_by ?? "El cliente"} lo aceptó ${r.accepted_via === "link" ? "desde este enlace" : "en el taller"}, el ${momentShown(r.accepted_at)}`,
                )}
              </p>
              <figure className="grid gap-1.5 rounded-control border-2 border-border-strong bg-surface-paper px-5 py-4">
                <figcaption className="text-app-label text-ink-muted">
                  Texto aceptado, versión{" "}
                  <span className="numeric">{r.terms_version}</span>
                </figcaption>
                <blockquote className="break-words whitespace-pre-line">
                  {r.terms_text}
                </blockquote>
              </figure>
            </Block>
          )
        )}

        <section
          aria-labelledby="dudas"
          className="grid gap-3 rounded-panel border-2 border-border-strong bg-surface-raised p-5 sm:p-7"
        >
          <h2 id="dudas" className="font-display text-app-title font-extrabold">
            ¿Alguna duda?
          </h2>
          {/* The shop's name and phone head the page: said once (F2-J4). */}
          <p className="text-ink-muted">Escríbale o llame al taller.</p>
          <div className="grid gap-2 sm:flex">
            {r.shop_whatsapp && (
              <Button asChild size="lg">
                <a
                  href={`${whatsappLink(r.shop_phone)}?text=${encodeURIComponent(askShop)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <WhatsappLogo aria-hidden="true" weight="bold" />
                  Escribir al taller
                </a>
              </Button>
            )}
            <Button asChild variant="outline" size="lg">
              <a href={`tel:${r.shop_phone}`}>
                <Phone aria-hidden="true" weight="bold" />
                Llamar
              </a>
            </Button>
          </div>
        </section>

        <ShopFooter shopName={r.shop_name} token={token}>
          <p className="rounded-control border-2 border-warning bg-warning-soft px-3 py-2 numeric text-ink">
            Este enlace vence el {dayLong(crDay(r.expires_at))}. Si lo necesita
            después, pídale otro al taller.
          </p>
        </ShopFooter>
      </main>
    </div>
  );
}

// The acceptance on a remembered device whose code is older than 30 minutes (F2-J5): a new one, asked where «Acepto» will be.
function Renew({
  g,
  token,
  code,
  tried,
}: {
  g: GateState;
  token: string;
  code: CodeSaid | null;
  // «Acepto» was pressed on a page left open past the 30 minutes.
  tried: boolean;
}) {
  return (
    <div id="renovar" className="grid scroll-mt-4 gap-3">
      {tried && (
        <Notice tone="warning" title="Todavía no quedó aceptada">
          Su último código ya tenía más de 30 minutos.
          {!g.locked && " Confirme con uno nuevo y acepte de nuevo."}
        </Notice>
      )}
      <div className="grid gap-5 rounded-panel border-2 border-border-strong bg-surface-raised p-5 sm:p-7">
        <div className="grid gap-1.5">
          <h3 className="font-display text-app-heading font-extrabold">
            {g.locked ? "Este enlace está bloqueado" : "Confirme que es usted"}
          </h3>
          <p className="text-pretty text-ink-muted">
            {g.locked
              ? "Lo bloqueamos por seguridad: se escribieron muchos códigos equivocados seguidos. Para aceptar, pídale al taller un enlace nuevo."
              : "Para aceptar hace falta un código de los últimos 30 minutos."}
          </p>
        </div>
        {g.locked ? (
          <ShopContact phone={g.shopPhone} whatsapp={g.shopWhatsapp} />
        ) : (
          <>
            <CodeNotices g={g} said={code} />
            <CodeAsk
              g={g}
              token={token}
              said={code}
              remember={null}
              from="acepto"
            />
          </>
        )}
      </div>
    </div>
  );
}

// Every thumbnail at once, a few dozen KB each: a lazy one asked after its link's 10 minutes would not load.
function Thumb({ src }: { src: string | null }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- a short-lived link to a private file, never optimised
    <img
      src={src}
      alt=""
      width={400}
      height={300}
      decoding="async"
      referrerPolicy="no-referrer"
      className="aspect-[4/3] h-auto w-full object-cover"
    />
  ) : (
    <span className="grid aspect-[4/3] place-items-center text-app-meta text-ink-muted">
      Ver la foto
    </span>
  );
}
