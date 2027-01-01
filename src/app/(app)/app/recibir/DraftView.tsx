import { ArrowRight, Buildings, User } from "@phosphor-icons/react/dist/ssr";
import { headers } from "next/headers";
import Link from "next/link";
import { moved } from "@/components/page-answers";
import { CompareList } from "@/components/compare-list";
import { KeptForm } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { belongingFields, belongingsFrom } from "@/lib/belongings";
import { phoneShown } from "@/lib/customer-display";
import { LIMITS } from "@/lib/customers";
import {
  damageFields,
  damagesFrom,
  loneNotesShown,
  zoneLabel,
} from "@/lib/damage";
import { BASE } from "@/lib/form-changes";
import { removalForm } from "@/lib/photos";
import {
  GONE_PAGE,
  kmShown,
  LAST_STEP,
  missingOf,
  nextStep,
  ownerChangeHref,
  placeOf,
  prevStep,
  RECIBIR,
  receptionHref,
  resumeHref,
  STEP_FORM,
  STEPS,
  stepHref,
  stepOf,
  stepsOf,
  stopOf,
  TO_RECIBIR,
} from "@/lib/reception";
import {
  differing,
  type FormStep,
  NO_VALUES,
  otherOf,
  stepRows,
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
  reviewedOf,
  shopTerms,
  type Draft,
} from "@/server/modules/receptions/receptions";
import { withThumbs } from "@/server/modules/receptions/photos";
import { shopDetails } from "@/server/modules/shops/admin";
import { Region, RegionTitle } from "@/components/ui/region";
import { OwnerChange } from "../vehiculos/[id]/dueno/OwnerChange";
import { foundOf, overIn, ownerFrom } from "../vehiculos/owner";
import { OwnerFlow } from "../vehiculos/OwnerFlow";
import { AcceptanceForm } from "./AcceptanceForm";
import { ActionBar } from "./ActionBar";
import {
  dropConflictAction,
  removePhotoAction,
  saveStepAction,
} from "./actions";
import { Frame } from "./Frame";
import {
  dayOf,
  ownerName,
  type ReceiveCtx,
  valuesOf,
  VehicleCard,
} from "./parts";
import { ReceptionGone } from "./ReceptionGone";
import { missingLine, Recorded } from "./Recorded";
import { StepForm } from "./StepForm";

type Params = Record<string, string | string[] | undefined>;
// The notice that says which steps «Recibir» waits for.
const missingId = (draft: string) => `faltan-${draft}`;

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
    const how = await goneAs(ctx, id);
    // Received: opened anew, its own page shows it (F2-H).
    if (!n || (!h.has("rsc") && !h.has("next-action")))
      return how === "received"
        ? moved(
            `${receptionHref(id)}?aviso=recepcion-recibida`,
            "Lo llevamos a la recepción, que ya se recibió.",
          )
        : moved(GONE_PAGE, TO_RECIBIR);
    return (
      <ReceptionGone
        key={`${id}:${n}`}
        shopId={ctx.shopId}
        receptionId={id}
        step={n}
        how={how}
        formToken={newFormToken()}
      />
    );
  }
  // No step, or one not reached yet: where the draft stopped.
  if (!n || n > nextStep(d.step))
    return moved(
      resumeHref(d.id, d.step),
      "Lo llevamos a la recepción, al paso donde quedó.",
    );
  const frame = { draft: d, shopId: ctx.shopId, since };

  if (n === LAST_STEP) return <Receive ctx={ctx} params={params} {...frame} />;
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
        back={prevStep(step)}
        lastKm={d.lastKm && { km: d.lastKm.km, at: dayOf.format(d.lastKm.at) }}
        lastReported={
          d.lastVisit?.reported
            ? { text: d.lastVisit.reported, at: dayOf.format(d.lastVisit.at) }
            : null
        }
        stop={stopOf(d, step)}
        drawing={d.drawing}
        damagesLeft={d.damagesLeft}
        photos={
          step === 7
            ? {
                shopId: ctx.shopId,
                receptionId: d.id,
                photos: await withThumbs(d.photos, ctx),
                marks: (d.damages ?? []).map((m) => ({
                  zone: m.zone,
                  label: zoneLabel(m.zone),
                })),
                moto: d.drawing === "motorcycle",
              }
            : undefined
        }
      />
    </KeptForm>
  );
  return (
    <Frame
      {...frame}
      current={step}
      title={STEPS[step - 1].title}
      lead={STEPS[step - 1].lead}
      form={STEP_FORM}
    >
      {step === 2 ? (
        <Owner ctx={ctx} draft={d} params={params} answer={answer}>
          {form}
        </Owner>
      ) : (
        form
      )}
      {/* Step 7's «Quitar» before the scripts: each photo's own form, outside the step's (F2-I3). */}
      {step === 7 &&
        d.photos.map((p) => (
          <form
            key={p.id}
            id={removalForm(p.id)}
            action={removePhotoAction}
            hidden
          >
            <input type="hidden" name="shopId" value={ctx.shopId} />
            <input type="hidden" name="receptionId" value={d.id} />
            <input type="hidden" name="photoId" value={p.id} />
          </form>
        ))}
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
        <p className="font-display text-app-heading font-extrabold">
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
    <RegionTitle as="h3" className="text-app-label font-bold">
      Dueño
    </RegionTitle>
  );
  // The step's form stays where it is as the change opens and closes, so what was typed stays; hidden while a new customer is written.
  const withForm = (area: React.ReactNode) => (
    <div className="group/dueno contents">
      {area}
      <div className="contents group-has-[[data-new-owner]]/dueno:hidden">
        {children}
      </div>
    </div>
  );
  if (!changing)
    return withForm(
      <Region className="grid gap-3">
        {heading}
        <OwnerCard draft={d} />
        <Link
          href={ownerChangeHref(d.vehicle.id, back)}
          className={linkish}
          data-keeps-form
        >
          El vehículo cambió de dueño
        </Link>
      </Region>,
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
        <Region className="grid gap-3">
          {heading}
          <OwnerCard draft={d} />
        </Region>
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
        over={overIn(text("de"))}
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
            owner={{
              id: d.owner.id,
              name: d.owner.erased ? "un cliente borrado" : ownerName(d.owner),
            }}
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
  const rows = stepRows(
    differ.length ? differ : STEP_FIELDS[step],
    theirs,
    mine,
  );
  // A note with no damage chosen yet is no mark, and is this person's too.
  const notes = kept.notes && loneNotesShown(kept.notes);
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
        rows={
          notes
            ? rows.map((r) => ({
                ...r,
                mine: mine.damages ? `${r.mine}\n${notes}` : notes,
              }))
            : rows
        }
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
          {/* As shown above: another step's save meanwhile is no conflict. */}
          {STEP_FIELDS[step].map((f) => (
            <input
              key={f}
              type="hidden"
              name={`${BASE}${f}`}
              value={theirs[f]}
            />
          ))}
          {/* What was typed, «Lo trae otra persona» on with it. */}
          {step === 2 &&
            (mine.broughtByName || mine.broughtByPhone) &&
            hidden("broughtBy", "1")}
          {/* The marks and the list go as their steps' own fields: a kind and a note per zone, a checkbox per item. */}
          {Object.entries(
            step === 5
              ? { ...damageFields(damagesFrom(mine.damages)), ...kept.notes }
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

// Step 8 (F2-H, F2-J3): what was recorded with each step's «Cambiar», the text the customer accepts, at the counter or by link, and «Recibir».
async function Receive({
  ctx,
  params,
  draft: d,
  shopId,
  since,
}: {
  ctx: ReceiveCtx;
  params: Params;
  draft: Draft;
  shopId: string;
  since: number;
}) {
  const [shop, answer] = await Promise.all([
    shopDetails(ctx),
    carriedAnswer(params),
  ]);
  const terms = shopTerms(shop);
  const lower =
    d.odometerKm !== null && d.lastKm && d.odometerKm < d.lastKm.km
      ? { km: d.odometerKm, last: d.lastKm }
      : null;
  // The owner accepts, or whoever brought it on their behalf.
  const names = [
    ...new Set(
      [d.owner.erased ? "" : ownerName(d.owner), d.broughtByName ?? ""].filter(
        Boolean,
      ),
    ),
  ];
  const step = STEPS[STEPS.length - 1];
  // A required step without its answer (marks off a type changed since; F2-H3): «Recibir» waits for it, and says which.
  const missing = missingOf(d);
  return (
    <Frame
      draft={d}
      shopId={shopId}
      since={since}
      current={LAST_STEP}
      title={step.title}
      lead={step.lead}
    >
      {missing.length > 0 && (
        <Notice
          id={missingId(d.id)}
          tone="warning"
          title="Antes de recibir, complete estos pasos"
        >
          <ul className="grid gap-1">
            {missing.map((m) => (
              <li key={m.n}>
                <Link
                  href={stepHref(d.id, m.n)}
                  className="inline-flex min-h-tap items-center font-bold underline underline-offset-4 hover:decoration-2 focus-visible:outline-3 focus-visible:outline-focus"
                >
                  Paso {placeOf(m.n)}, {STEPS.find((s) => s.n === m.n)?.title}
                </Link>
                : {missingLine(m).toLowerCase()}
              </li>
            ))}
          </ul>
        </Notice>
      )}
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
      <KeptForm
        key={`${d.id}:${LAST_STEP}`}
        owner={`${ctx.profileId}:${ctx.shopId}`}
        name={`paso-${LAST_STEP}`}
        answer={answer}
        carry={stepsOf(d.id)}
      >
        <AcceptanceForm
          shopId={shopId}
          receptionId={d.id}
          reviewed={reviewedOf(d, terms)}
          formToken={newFormToken()}
          terms={terms}
          names={names}
          email={d.owner.email}
          backHref={stepHref(d.id, prevStep(LAST_STEP))}
          waits={missing.length > 0 ? missingId(d.id) : undefined}
          stop={stopOf(d, LAST_STEP)}
          summary={
            <Recorded
              shown={{ ...d, photos: await withThumbs(d.photos, ctx) }}
              missing={missing}
              edit={{ label: "Cambiar", href: (n) => stepHref(d.id, n) }}
            />
          }
        />
      </KeptForm>
    </Frame>
  );
}
