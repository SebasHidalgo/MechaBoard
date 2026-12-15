import {
  ArrowLeft,
  ArrowRight,
  Buildings,
  Check,
  User,
} from "@phosphor-icons/react/dist/ssr";
import { headers } from "next/headers";
import Link from "next/link";
import { VehicleDrawing } from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { KeptForm } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import {
  belongingFields,
  belongingsFrom,
  belongingShown,
  belongingsShown,
} from "@/lib/belongings";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { LIMITS } from "@/lib/customers";
import { damageFields, damagesFrom, kindLabel, zoneLabel } from "@/lib/damage";
import {
  GONE_PAGE,
  kmShown,
  ownerChangeHref,
  RECIBIR,
  resumeHref,
  STEPS,
  stepHref,
  stepOf,
  SUMMARY,
  TO_RECIBIR,
} from "@/lib/reception";
import {
  differing,
  type FormStep,
  NO_VALUES,
  otherOf,
  STEP_FIELDS,
} from "@/lib/step-values";
import { vehicleFieldErrors } from "@/lib/vehicle-form";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { customerById } from "@/server/modules/customers/customers";
import { customerList } from "@/server/modules/customers/list";
import {
  conflictOf,
  draftById,
  goneAs,
  type Draft,
} from "@/server/modules/receptions/receptions";
import { OwnerChange } from "../vehiculos/[id]/dueno/OwnerChange";
import { foundOf, ownerFrom } from "../vehiculos/owner";
import { OwnerFlow } from "../vehiculos/OwnerFlow";
import { ActionBar } from "./ActionBar";
import { dropConflictAction, saveStepAction } from "./actions";
import { CompareList } from "./CompareList";
import { Frame, summaryOf } from "./Frame";
import {
  dayOf,
  ownerName,
  type ReceiveCtx,
  valuesOf,
  VehicleCard,
} from "./parts";
import { ReceptionGone } from "./ReceptionGone";
import { StepForm } from "./StepForm";
import { moved } from "@/components/page-answers";

type Params = Record<string, string | string[] | undefined>;

// A draft in Recibir (F2-F, R8; F2-F4): its step's own address, so a reload, another tab or another phone opens it as saved.
export async function DraftView({
  ctx,
  id,
  params,
  since,
}: {
  ctx: ReceiveCtx;
  id: string;
  params: Params;
  // When the page read: the draft's vehicle and owner are heard from then (docs/realtime.md).
  since: number;
}) {
  const n = stepOf(params.paso);
  const d = await draftById(ctx, id);
  // Opened anew, it lands on Recibir; drawn again under someone typing (a live update, a save), the page keeps what they typed (F2-F3).
  if (!d) {
    const h = await headers();
    if (!n || (!h.has("rsc") && !h.has("next-action")))
      return moved(GONE_PAGE, TO_RECIBIR);
    return (
      <ReceptionGone
        key={`${id}:${n}`}
        shopId={ctx.shopId}
        receptionId={id}
        step={n}
        how={await goneAs(ctx, id)}
        formToken={newFormToken()}
      />
    );
  }
  const last = STEPS.length;
  // No step, or one not reached yet: where the draft stopped.
  if (!n || (n < SUMMARY ? n > d.step + 1 : d.step < last))
    return moved(
      resumeHref(d.id, d.step),
      "Lo llevamos a la recepción, al paso donde quedó.",
    );
  const frame = { draft: d, shopId: ctx.shopId, since };

  if (n === SUMMARY) return <Summary {...frame} />;
  if (n === 1)
    return (
      <Frame
        {...frame}
        current={1}
        title={STEPS[0].title}
        lead="El que se recibe. Para otro, salga y busque su placa."
      >
        <VehicleCard vehicle={d.vehicle} owner={d.owner} />
        <p className="text-app-label text-ink-muted">
          Si el dueño cambió, lo cambia en el paso 2.
        </p>
        <ActionBar>
          <Link
            href={stepHref(d.id, 2)}
            className={buttonVariants({
              size: "lg",
              className: "flex-1",
            })}
          >
            Seguir
            <ArrowRight aria-hidden="true" weight="bold" />
          </Link>
        </ActionBar>
      </Frame>
    );

  const step = n as FormStep;
  const answer = await carriedAnswer(params);
  if (params.conflicto === "1")
    return (
      <Conflict ctx={ctx} draft={d} step={step} answer={answer} since={since} />
    );
  const owner = `${ctx.profileId}:${ctx.shopId}`;
  const form = (
    <KeptForm
      key={`${d.id}:${step}`}
      owner={owner}
      name={`paso-${step}`}
      answer={step === 2 && params.cambiar === "1" ? null : answer}
    >
      <StepForm
        shopId={ctx.shopId}
        receptionId={d.id}
        vehicleId={d.vehicle.id}
        step={step}
        revision={d.revision}
        formToken={newFormToken()}
        initial={valuesOf(d)}
        updatedBy={d.updatedBy}
        me={ctx.profileId}
        backHref={stepHref(d.id, step - 1)}
        lastKm={d.lastKm && { km: d.lastKm.km, at: dayOf.format(d.lastKm.at) }}
        lastReported={
          d.lastVisit?.reported
            ? { text: d.lastVisit.reported, at: dayOf.format(d.lastVisit.at) }
            : null
        }
        drawing={d.drawing}
        damagesLeft={d.damagesLeft}
      />
    </KeptForm>
  );
  return (
    <Frame
      {...frame}
      current={step}
      title={STEPS[step - 1].title}
      lead={STEPS[step - 1].lead}
    >
      {step === 2 ? (
        <Owner ctx={ctx} draft={d} params={params} answer={answer}>
          {form}
        </Owner>
      ) : (
        form
      )}
    </Frame>
  );
}

// The owner as the prototype draws them: who it is, and their phone for the roles that see contacts.
function OwnerCard({ draft: d }: { draft: Draft }) {
  const Icon = d.owner.kind === "company" ? Buildings : User;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-control border-2 border-border-strong bg-surface-raised p-3 sm:p-4">
      <span
        aria-hidden="true"
        className="grid size-11 shrink-0 place-items-center rounded-pill bg-surface-inverse text-ink-inverse"
      >
        <Icon weight="bold" className="size-5" />
      </span>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="font-display text-app-heading font-extrabold break-words">
          {ownerName(d.owner)}
          {d.owner.kind === "company" && (
            <span className="sr-only"> (empresa)</span>
          )}
        </p>
        {d.owner.phone && (
          <p className="numeric text-app-label text-ink-muted">
            {phoneShown(d.owner.phone)}
          </p>
        )}
      </div>
    </div>
  );
}

const linkish =
  "-ml-3 inline-flex min-h-tap items-center justify-self-start rounded-pill px-3 font-bold underline underline-offset-4 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-focus";

// Step 2's owner: the vehicle's, as the database holds it; changed here, in place (F2-F4, as the prototype), and an erased one before going on.
async function Owner({
  ctx,
  draft: d,
  params,
  answer,
  children,
}: {
  ctx: ReceiveCtx;
  draft: Draft;
  params: Params;
  answer: Awaited<ReturnType<typeof carriedAnswer>>;
  // The step's own form, under the owner.
  children: React.ReactNode;
}) {
  const back = stepHref(d.id, 2);
  const changing = params.cambiar === "1" || d.owner.erased;
  const heading = (
    <h3 className="text-app-label font-bold" id="dueno">
      Dueño
    </h3>
  );
  // The step's form stays where it is as the change opens and closes, so what was typed stays; hidden while a new customer is written.
  const withForm = (area: React.ReactNode) => (
    <div className="group/dueno contents">
      {area}
      <div className="contents group-has-[#nuevo-dueno]/dueno:hidden">
        {children}
      </div>
    </div>
  );
  if (!changing)
    return withForm(
      <section aria-labelledby="dueno" className="grid gap-3">
        {heading}
        <OwnerCard draft={d} />
        <Link
          href={ownerChangeHref(d.vehicle.id, back)}
          className={linkish}
          data-keeps-form
        >
          El vehículo cambió de dueño
        </Link>
      </section>,
    );
  const text = (k: string) => (typeof params[k] === "string" ? params[k] : "");
  const named = text("dueno");
  const c =
    named && named !== d.owner.id ? await customerById(ctx, named) : null;
  const chosen = c && !c.erasedAt ? ownerFrom(c) : null;
  const gone =
    named && named !== d.owner.id && !chosen
      ? (vehicleFieldErrors([c ? "ownerId.borrado" : "ownerId.no-esta"])
          .ownerId ?? null)
      : null;
  const query = text("q").trim().slice(0, LIMITS.name);
  const asked = text("buscar") === "1";
  const results =
    query && !chosen
      ? foundOf(await customerList(ctx, { query, byId: asked }))
      : null;
  const adding = text("nuevo") === "1" && !chosen;
  return withForm(
    <div className="grid gap-5">
      {d.owner.erased ? (
        <Notice tone="warning" title="Su dueño fue borrado">
          Antes de seguir, elija o agregue al dueño de ahora.
        </Notice>
      ) : (
        <section aria-labelledby="dueno" className="grid gap-3">
          {heading}
          <OwnerCard draft={d} />
        </section>
      )}
      <OwnerFlow
        shopId={ctx.shopId}
        param="dueno"
        path={RECIBIR}
        keep={{ recepcion: d.id, paso: "2", cambiar: "1" }}
        label="Buscar al nuevo dueño"
        title="¿De quién es ahora?"
        level={3}
        current={d.owner.id}
        chosen={chosen}
        gone={gone}
        query={query}
        asked={asked}
        results={results}
        adding={adding}
        newOwner={{
          keptOwner: `${ctx.profileId}:${ctx.shopId}`,
          formToken: newFormToken(),
          fields: { paraVehiculo: d.vehicle.id, volver: back },
          answer: adding ? answer : null,
        }}
        kept="Lo que escribió en este paso sigue ahí."
      >
        <div className="grid gap-4 rounded-control border-2 border-border-subtle bg-surface-paper p-4">
          <OwnerChange
            shopId={ctx.shopId}
            vehicleId={d.vehicle.id}
            formToken={newFormToken()}
            volver={back}
            answer={params.cambiar === "1" && !adding ? answer : null}
          />
          {!d.owner.erased && (
            <Link href={back} className={linkish} data-keeps-form>
              Sigue siendo de{" "}
              {d.owner.kind === "company"
                ? ownerName(d.owner)
                : ownerName(d.owner).split(" ")[0]}
            </Link>
          )}
        </div>
      </OwnerFlow>
    </div>,
  );
}

// A save without scripts that met another person's (F2-F2): the same choice as the dialog, in the step's card; what was typed waits here.
async function Conflict({
  ctx,
  draft: d,
  step,
  answer,
  since,
}: {
  ctx: ReceiveCtx;
  draft: Draft;
  step: FormStep;
  answer: Awaited<ReturnType<typeof carriedAnswer>>;
  since: number;
}) {
  const kept = await conflictOf(ctx, d.id);
  if (!kept || kept.step !== step)
    return moved(stepHref(d.id, step), "Lo llevamos al paso de la recepción.");
  const theirs = valuesOf(d);
  const mine = { ...NO_VALUES, ...kept.typed };
  const differ = differing(step, theirs, mine);
  const other = otherOf(d.updatedBy, ctx.profileId);
  const said = refusalToast(answer);
  const hidden = (name: string, value: string | number) => (
    <input type="hidden" name={name} value={value} />
  );
  return (
    <Frame
      draft={d}
      shopId={ctx.shopId}
      since={since}
      current={step}
      title={`${other.name} guardó este paso antes que usted`}
      lead="Elija con cuál se queda. Lo que usted escribió no se ha perdido."
    >
      {said && <AnswerToast {...said} id="conflicto" />}
      <CompareList
        other={other}
        fields={differ.length ? differ : STEP_FIELDS[step]}
        theirs={theirs}
        mine={mine}
      />
      <div className="flex flex-col-reverse gap-2 border-t-2 border-border-subtle pt-5 sm:flex-row sm:justify-end">
        <form action={dropConflictAction}>
          {hidden("shopId", ctx.shopId)}
          {hidden("receptionId", d.id)}
          {hidden("step", step)}
          <Button
            type="submit"
            variant="outline"
            size="lg"
            className="w-full sm:w-auto"
          >
            Usar lo de {other.of}
          </Button>
        </form>
        <form action={saveStepAction}>
          {hidden("shopId", ctx.shopId)}
          {hidden("receptionId", d.id)}
          {hidden("step", step)}
          {hidden("revision", d.revision)}
          {hidden("formToken", newFormToken())}
          {hidden("replace", "1")}
          {hidden("stay", "1")}
          {step === 5 && hidden("drawing", d.drawing)}
          {/* What was typed, «Lo trae otra persona» on with it. */}
          {step === 2 &&
            (mine.broughtByName || mine.broughtByPhone) &&
            hidden("broughtBy", "1")}
          {/* The marks and the list go as their steps' own fields: a kind and a note per zone, a checkbox per item. */}
          {Object.entries(
            step === 5
              ? damageFields(damagesFrom(mine.damages))
              : step === 6
                ? {
                    ...belongingFields(belongingsFrom(mine.belongings)),
                    belongingsNote: mine.belongingsNote,
                  }
                : Object.fromEntries(
                    STEP_FIELDS[step].map((f) => [f, mine[f]]),
                  ),
          ).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <Button type="submit" size="lg" className="w-full sm:w-auto">
            Guardar lo mío
          </Button>
        </form>
      </div>
    </Frame>
  );
}

// A draft past its last step built so far (F2-F): what it holds, each step changed from here; it waits in «En curso».
function Summary({
  draft: d,
  shopId,
  since,
}: {
  draft: Draft;
  shopId: string;
  since: number;
}) {
  const last = STEPS.length;
  const plate = plateShown(d.vehicle.plate, d.vehicle.noPlate);
  const lower =
    d.odometerKm !== null && d.lastKm && d.odometerKm < d.lastKm.km
      ? { km: d.odometerKm, last: d.lastKm }
      : null;
  return (
    <Frame
      draft={d}
      shopId={shopId}
      since={since}
      current={SUMMARY}
      title="Lo anotado"
      lead={`${plate}, ${d.vehicle.line}. Queda en «En curso», en Inicio, para seguirla desde cualquier teléfono; cada paso se puede cambiar.`}
    >
      {d.damagesLeft > 0 && (
        <Notice
          tone="warning"
          title="Revise los daños: el tipo del vehículo cambió"
        >
          {d.damagesLeft === 1
            ? "Un daño marcado antes era de una parte que el dibujo de ahora no tiene."
            : `${d.damagesLeft} daños marcados antes eran de partes que el dibujo de ahora no tiene.`}{" "}
          Ábralo en «Cambiar» y márquelo de nuevo si sigue ahí.
        </Notice>
      )}
      {lower && (
        <Notice
          tone="warning"
          title="El kilometraje es menor que la última vez"
        >
          Anotó {kmShown(lower.km)}; la última vez fueron{" "}
          {kmShown(lower.last.km)} ({dayOf.format(lower.last.at)}). Revise el
          número; si cambiaron el tablero, está bien así.
        </Notice>
      )}
      <dl className="divide-y-2 divide-border-subtle overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
        {STEPS.map((s) => (
          // «Cambiar» on the step's own line: the value below takes the row's whole width.
          <div key={s.n} className="grid gap-0.5 px-4 py-2.5">
            <dt className="flex min-h-tap items-center justify-between gap-3 text-app-meta font-semibold text-ink-muted">
              {s.title}
              {s.n > 1 && (
                <Link
                  href={stepHref(d.id, s.n)}
                  className="-mr-3 inline-flex min-h-tap shrink-0 items-center rounded-pill px-3 text-app-label font-bold text-ink underline underline-offset-4 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-focus"
                >
                  Cambiar<span className="sr-only">: {s.title}</span>
                </Link>
              )}
            </dt>
            {s.n === 5 && d.damages?.length ? (
              // Each mark by its number on the drawing.
              <dd className="grid gap-4 pb-2 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:items-start">
                <VehicleDrawing
                  drawing={d.drawing}
                  marks={d.damages}
                  className="mx-auto w-full max-w-52"
                />
                <ol className="grid gap-2">
                  {d.damages.map((m, i) => (
                    <li key={m.zone} className="flex items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className="grid size-7 shrink-0 place-items-center rounded-pill bg-danger numeric text-app-label font-bold text-danger-ink"
                      >
                        {i + 1}
                      </span>
                      <span className="grid min-w-0 gap-0.5 pt-0.5">
                        <span className="font-semibold break-words">
                          {zoneLabel(m.zone)}: {kindLabel(m.kind).toLowerCase()}
                        </span>
                        {m.note && (
                          <span className="text-app-label break-words text-ink-muted">
                            {m.note}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              </dd>
            ) : s.n === 6 && (d.belongings?.length || d.belongingsNote) ? (
              // Each thing on its line, then the note.
              <dd className="grid gap-1.5 pb-1">
                {d.belongings && (
                  <ul className="grid gap-0.5 font-semibold break-words">
                    {d.belongings.length === 0 ? (
                      <li>{belongingsShown(d.belongings)}</li>
                    ) : (
                      d.belongings.map((b) => (
                        <li key={b.item}>{belongingShown(b)}</li>
                      ))
                    )}
                  </ul>
                )}
                {d.belongingsNote && (
                  <p className="text-app-label break-words whitespace-pre-line text-ink-muted">
                    Nota: {d.belongingsNote}
                  </p>
                )}
              </dd>
            ) : (
              <dd className="font-semibold break-words whitespace-pre-line">
                {summaryOf(d, s.n) || "Nada anotado"}
              </dd>
            )}
          </div>
        ))}
      </dl>
      <ActionBar>
        <Link
          href={stepHref(d.id, last)}
          className={buttonVariants({
            variant: "outline",
            size: "lg",
            className: "px-5",
          })}
        >
          <ArrowLeft aria-hidden="true" weight="bold" />
          Atrás
        </Link>
        <Link
          href="/app"
          className={buttonVariants({
            size: "lg",
            className: "flex-1",
          })}
        >
          <Check aria-hidden="true" weight="bold" />
          Listo
        </Link>
      </ActionBar>
    </Frame>
  );
}
