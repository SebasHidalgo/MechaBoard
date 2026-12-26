"use client";

import {
  ArrowClockwise,
  Camera,
  Plus,
  Trash,
} from "@phosphor-icons/react/dist/ssr";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useFetchAgain } from "@/components/live/context";
import { legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Notice } from "@/components/ui/notice";
import { PhotoLink, PhotoViewer } from "@/components/ui/photo-viewer";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import {
  EXTRA_PHOTOS_MAX,
  GUIDED,
  GUIDED_PHOTOS,
  PHOTO_MESSAGES,
  photoName,
  type PhotoSlot,
  removalForm,
  type ShownPhoto,
} from "@/lib/photos";
import { PHOTOS_NONE, PHOTOS_REASON_MAX, STEP_PROBLEM } from "@/lib/reception";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { removePhotoAction } from "./actions";
import { NoneChoice } from "./NoneChoice";
import {
  forget,
  retry,
  type Sending,
  serverSnapshot,
  snapshot,
  subscribe,
  take,
  travelling,
} from "./photo-send";
import { PhotoCaption } from "./PhotoCaption";
import { PhotoOutline } from "./PhotoOutline";

const REASON = "photosNoneReason";
const small =
  "inline-flex min-h-tap flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-pill border-2 px-3 text-app-label font-bold select-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus aria-disabled:cursor-not-allowed aria-disabled:border-border-subtle aria-disabled:bg-surface-sunken aria-disabled:text-ink-muted";
const quiet = `${small} border-border-strong bg-surface-paper hover:bg-surface active:bg-surface-sunken`;
const strong = `${small} border-surface-inverse bg-surface-inverse text-ink-inverse hover:bg-surface-inverse-hover`;

type Target = { slot: PhotoSlot; zone: string | null; caption: string | null };
type Shown =
  | { state: "empty" }
  | { state: "sending"; item: Sending }
  | { state: "failed"; item: Sending }
  | { state: "sent"; id: string; thumb: string | null };

// What a slot shows: its photo on its way or refused first, then the one the server holds.
function shownOf(
  item: Sending | undefined,
  saved: ShownPhoto | undefined,
): Shown {
  if (item?.failed) return { state: "failed", item };
  if (item && !item.done) return { state: "sending", item };
  if (item?.done)
    return {
      state: "sent",
      id: item.done.id,
      thumb: item.preview ?? item.done.thumbUrl,
    };
  return saved
    ? { state: "sent", id: saved.id, thumb: saved.thumb }
    : { state: "empty" };
}

/** Step 7 (R9, F2-I): five guided photos, one a marked damage, up to four more; or «No se pudieron tomar fotos» and why. */
export function PhotoFields({
  shopId,
  receptionId,
  photos,
  marks,
  moto,
  none,
  savedNone,
  reason,
  errors,
}: {
  shopId: string;
  receptionId: string;
  // As the server holds them, each with its thumbnail's short link.
  photos: ShownPhoto[];
  // Step 5's marks, by the drawing's order.
  marks: { zone: string; label: string }[];
  moto: boolean;
  none: boolean;
  // Saved so: a photo sent once it is unticked takes the reason's place.
  savedNone: boolean;
  reason: string;
  errors: Partial<Record<string, string>>;
}) {
  const live = useHydrated();
  // Seguir with neither the five nor «none»: the five slots and «none» are marked a moment (docs/forms.md).
  const missing = !!errors[STEP_PROBLEM];
  const fetchAgain = useFetchAgain();
  const all = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const list = all.filter((i) => i.receptionId === receptionId);
  const [noneOn, setNoneOn] = useState(none);
  const [removing, setRemoving] = useState<string[]>([]);
  const [caption, setCaption] = useState("");
  const [captionMissing, setCaptionMissing] = useState(false);
  const captionField = useRef<HTMLInputElement>(null);
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<Target | null>(null);
  const saved = photos.filter((p) => !removing.includes(p.id));

  // A photo the page now shows from the server leaves the list: sent, or recorded though its answer was lost; so does one whose slot shows another phone's sent after it.
  const held = photos.map((p) => `${p.id}/${p.slot}/${p.zone ?? ""}`).join();
  useEffect(() => {
    const now = held.split(",").map((h) => h.split("/"));
    const inSlot = (i: Sending) =>
      now.find(
        ([, slot, zone]) => slot === i.slot && zone === (i.zone ?? ""),
      )?.[0] ?? null;
    forget(
      list
        .filter(
          (i) =>
            ((i.done || i.failed) && now.some(([id]) => id === i.id)) ||
            (i.done &&
              i.slot !== "extra" &&
              inSlot(i) !== (i.replaces ?? null)),
        )
        .map((i) => i.key),
    );
  }, [held, list]);
  // Leaving with a photo on its way asks first.
  const busy = travelling(list);
  useEffect(() => {
    if (!busy) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy]);

  const open = (to: Target) => {
    if (noneOn) return;
    target.current = to;
    input.current?.click();
  };
  const chosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = "";
    const to = target.current;
    if (!file || !to) return;
    if (to.slot === "extra") setCaption("");
    const before = saved.find(
      (p) => p.slot === to.slot && p.zone === to.zone && to.slot !== "extra",
    );
    void take(
      file,
      {
        ...to,
        receptionId,
        unmark: savedNone && !noneOn,
        replaces: before?.id ?? null,
      },
      shopId,
      fetchAgain,
    );
  };
  const remove = async (id: string, name: string) => {
    setRemoving((r) => [...r, id]);
    const form = new FormData();
    form.set("shopId", shopId);
    form.set("receptionId", receptionId);
    form.set("photoId", id);
    const answer = await removePhotoAction(form);
    if (answer.ok) {
      forget(list.filter((i) => i.done?.id === id).map((i) => i.key));
      toast.success(`Se quitó la foto: ${name}.`);
      fetchAgain();
      return;
    }
    setRemoving((r) => r.filter((x) => x !== id));
    toast.warning(answer.error);
  };

  const itemOf = (slot: PhotoSlot, zone: string | null = null) =>
    list.findLast((i) => i.slot === slot && i.zone === zone);
  const guided = GUIDED.map((g) => ({
    ...g,
    shown: shownOf(
      itemOf(g.slot),
      saved.find((p) => p.slot === g.slot),
    ),
  }));
  const taken = guided.filter((g) => g.shown.state === "sent").length;
  const extrasSaved = saved.filter((p) => p.slot === "extra");
  const extrasOnWay = list.filter(
    (i) =>
      i.slot === "extra" &&
      !(
        i.done &&
        (removing.includes(i.done.id) ||
          extrasSaved.some((p) => p.id === i.done?.id))
      ),
  );
  const extras =
    extrasSaved.length + extrasOnWay.filter((i) => !i.failed).length;
  const holds = saved.length > 0 || list.some((i) => !i.failed);
  // A damage's photo whose mark the drawing now leaves out (its type changed): shown, so it can be taken out.
  const strays = saved.filter(
    (p) => p.slot === "damage" && !marks.some((m) => m.zone === p.zone),
  );
  const addExtra = () => {
    if (noneOn) return;
    // What it shows first: the photo is asked for only with its caption (F2-I2).
    if (!caption.trim()) {
      setCaptionMissing(true);
      captionField.current?.focus();
      return;
    }
    open({ slot: "extra", zone: null, caption: caption.trim() });
  };
  const heldNote = "Desmarque «No se pudieron tomar fotos» para tomarlas.";

  const actions = (s: Shown, to: Target, name: string) => {
    const held = noneOn || undefined;
    if (s.state === "sending")
      return (
        <p className="text-app-meta font-semibold text-ink-muted">Enviando…</p>
      );
    if (s.state === "failed")
      return (
        <div className="grid gap-1.5">
          <p role="alert" className="text-app-meta font-semibold text-ink">
            {PHOTO_MESSAGES[s.item.failed!]}
          </p>
          <div className="flex flex-wrap gap-2">
            {s.item.blobs ? (
              <button
                type="button"
                className={strong}
                onClick={() => void retry(s.item.key, shopId, fetchAgain)}
              >
                <ArrowClockwise
                  aria-hidden="true"
                  weight="bold"
                  className="size-4"
                />
                Reintentar
              </button>
            ) : (
              <button type="button" className={strong} onClick={() => open(to)}>
                <Camera aria-hidden="true" weight="bold" className="size-4" />
                Tomar de nuevo
              </button>
            )}
            <button
              type="button"
              aria-label={`Quitar la foto que no se envió: ${name}`}
              className={quiet}
              onClick={() => forget([s.item.key])}
            >
              <Trash aria-hidden="true" weight="bold" className="size-4" />
              Quitar
            </button>
          </div>
        </div>
      );
    if (s.state === "sent")
      return (
        <div className="flex flex-wrap gap-2">
          {to.slot !== "extra" && (
            <button
              type="button"
              aria-disabled={held}
              aria-label={`Repetir la foto: ${name}`}
              className={quiet}
              onClick={() => !held && open(to)}
            >
              <Camera aria-hidden="true" weight="bold" className="size-4" />
              Repetir
            </button>
          )}
          <button
            type="button"
            aria-label={`Quitar la foto: ${name}`}
            className={quiet}
            onClick={() => void remove(s.id, name)}
          >
            <Trash aria-hidden="true" weight="bold" className="size-4" />
            Quitar
          </button>
        </div>
      );
    return (
      <button
        type="button"
        aria-disabled={held}
        aria-describedby={held ? id("nota") : undefined}
        aria-label={`Tomar la foto: ${name}`}
        className={strong}
        onClick={() => !held && open(to)}
      >
        <Camera aria-hidden="true" weight="bold" className="size-4" />
        Tomar foto
      </button>
    );
  };

  const picture = (s: Shown, name: string, outline: React.ReactNode) => (
    <figure className="relative aspect-[4/3] min-w-0 overflow-hidden rounded-control border-2 border-border-strong bg-surface-sunken">
      {s.state === "sent" && s.thumb ? (
        <PhotoLink
          id={s.id}
          href={`/app/fotos/${s.id}`}
          label={`Abrir la foto: ${name}`}
          className="block size-full focus-visible:outline-3 focus-visible:-outline-offset-4 focus-visible:outline-focus"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived link to a private file, never optimised */}
          <img
            src={s.thumb}
            alt={`Foto: ${name}`}
            className="size-full object-cover"
          />
        </PhotoLink>
      ) : (s.state === "sending" || s.state === "failed") && s.item.preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- the photo on this phone, before it is sent
        <img
          src={s.item.preview}
          alt=""
          className="size-full object-cover opacity-60"
        />
      ) : (
        outline
      )}
      {s.state === "sending" && (
        <div className="absolute inset-x-2 bottom-2 grid gap-1">
          <progress
            max={100}
            value={Math.round(s.item.progress * 100)}
            aria-label={`Enviando la foto: ${name}`}
            className="h-2 w-full overflow-hidden rounded-pill [&::-moz-progress-bar]:bg-surface-inverse [&::-webkit-progress-bar]:bg-surface-raised [&::-webkit-progress-value]:bg-surface-inverse"
          />
        </div>
      )}
      <figcaption
        className={cn(
          "absolute left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-pill border-[1.5px] border-border-strong bg-surface-paper px-2 text-app-meta font-bold",
          s.state === "sending" ? "top-1.5" : "bottom-1.5",
        )}
      >
        {name}
      </figcaption>
    </figure>
  );

  const noneChoice = (
    <div
      className="group/none grid gap-3"
      onChange={(e) => {
        const t = e.target;
        // React reads a checkbox's change from its click, even one NoneChoice held back.
        if (t instanceof HTMLInputElement && t.name === PHOTOS_NONE)
          setNoneOn(t.checked && !holds);
      }}
    >
      <NoneChoice
        name={PHOTOS_NONE}
        label="No se pudieron tomar fotos"
        defaultChecked={none}
        held={holds}
        heldNote="Hay fotos tomadas. Quítelas para marcar esto."
        missing={missing}
        holds={() => holds}
      />
      {/* Shown while it is marked, before the scripts too. */}
      <div className="hidden gap-1.5 group-has-checked/none:grid">
        <label htmlFor={id(REASON)} className="text-app-label font-bold">
          Por qué no se pudieron tomar
        </label>
        <Textarea
          id={id(REASON)}
          name={REASON}
          rows={3}
          defaultValue={reason}
          maxLength={PHOTOS_REASON_MAX}
          placeholder="Ej.: Llegó de noche y sin luz en el taller."
          aria-invalid={errors[REASON] ? true : undefined}
          aria-describedby={errors[REASON] ? id(`${REASON}-error`) : undefined}
        />
        {errors[REASON] && (
          <FieldError id={id(`${REASON}-error`)}>{errors[REASON]}</FieldError>
        )}
      </div>
    </div>
  );

  // As the slots show them: one just sent is there before the page is fetched again, in its slot's place.
  const sent = list.flatMap((i) =>
    i.done && (i.slot === "extra" || itemOf(i.slot, i.zone) === i)
      ? [{ ...i.done, thumb: i.preview ?? i.done.thumbUrl }]
      : [],
  );
  const order = [...GUIDED.map((g) => g.slot), "damage", "extra"];
  const viewed = [
    ...saved.filter(
      (p) =>
        !sent.some(
          (s) =>
            s.id === p.id ||
            (s.slot !== "extra" && s.slot === p.slot && s.zone === p.zone),
        ),
    ),
    ...sent.filter((s) => !removing.includes(s.id)),
  ]
    .sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot))
    .map((p) => ({
      id: p.id,
      name: photoName(p),
      thumb: p.thumb,
      href: `/app/fotos/${p.id}`,
    }));

  const five = taken === GUIDED_PHOTOS;
  // Without the scripts nothing is shrunk nor freed of its location (docs/f2.md, R9): the photos sent show, the five go on, else only «none» is offered.
  const waiting = !live && (
    <div className="grid content-start gap-5 [grid-area:1/1]">
      {five ? (
        <Notice title="Las cinco fotos ya están">
          Se enviaron con JavaScript; puede seguir. Para cambiar una, active
          JavaScript.
        </Notice>
      ) : (
        <Notice tone="warning" title="Las fotos necesitan JavaScript">
          Antes de enviar cada foto, esta página la achica y le quita la
          ubicación en el teléfono; sin JavaScript no puede hacerlo, y una foto
          del teléfono pesa más de lo que el servidor recibe. Active JavaScript
          o use otro navegador. Si no se puede,{" "}
          {saved.length > 0 && "quite las fotos que se enviaron, "}marque «No se
          pudieron tomar fotos» y diga por qué.
        </Notice>
      )}
      {saved.length > 0 && (
        <ul
          aria-label="Fotos enviadas"
          data-step-missing={missing || undefined}
          className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3"
        >
          {saved.map((p) => (
            <li key={p.id} className="grid min-w-0 content-start gap-2">
              {picture(shownOf(undefined, p), photoName(p), null)}
              {/* Short of five, its own form outside the step's (DraftView): the page comes back without it. */}
              {!five && (
                <button
                  type="submit"
                  form={removalForm(p.id)}
                  aria-label={`Quitar la foto: ${photoName(p)}`}
                  className={cn(quiet, "justify-self-start")}
                >
                  <Trash aria-hidden="true" weight="bold" className="size-4" />
                  Quitar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <PhotoViewer photos={viewed}>
      <div className="grid gap-7">
        {/* Before the scripts, the slots' room is kept under what is said instead: their arrival moves nothing (F2-J5). */}
        <div className="grid">
          {waiting}
          <div
            className={cn(
              "grid gap-7 [grid-area:1/1]",
              !live && "invisible noscript:hidden",
            )}
          >
            <input
              ref={input}
              type="file"
              accept="image/*,.heic,.heif"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={chosen}
            />
            <fieldset className="grid gap-3">
              <legend
                className={cn(
                  legendClass,
                  "flex w-full items-baseline justify-between gap-3",
                )}
              >
                <span>Las cinco fotos</span>
                <span className="numeric text-app-label font-semibold text-ink-muted">
                  {taken} de {GUIDED_PHOTOS}
                </span>
              </legend>
              {noneOn && (
                <p id={id("nota")} className="text-app-label text-ink-muted">
                  {heldNote}
                </p>
              )}
              <ul
                data-step-missing={missing || undefined}
                className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3"
              >
                {guided.map((g) => (
                  <li key={g.slot} className="grid min-w-0 content-start gap-2">
                    {picture(
                      g.shown,
                      g.label,
                      <PhotoOutline slot={g.slot} moto={moto} />,
                    )}
                    <p className="text-app-meta text-ink-muted">{g.hint}</p>
                    {actions(
                      g.shown,
                      { slot: g.slot, zone: null, caption: null },
                      g.label,
                    )}
                  </li>
                ))}
              </ul>
            </fieldset>

            {(marks.length > 0 || strays.length > 0) && (
              <fieldset className="grid gap-3">
                <legend className={legendClass}>
                  Fotos de los daños{" "}
                  <span className="font-semibold text-ink-muted">
                    (opcional)
                  </span>
                </legend>
                <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
                  {marks.map((m, i) => {
                    const name = `Daño ${i + 1}: ${m.label}`;
                    const s = shownOf(
                      itemOf("damage", m.zone),
                      saved.find(
                        (p) => p.slot === "damage" && p.zone === m.zone,
                      ),
                    );
                    return (
                      <li
                        key={m.zone}
                        className="grid min-w-0 content-start gap-2"
                      >
                        {picture(
                          s,
                          `${i + 1}. ${m.label}`,
                          <span className="grid size-full place-items-center bg-surface-paper">
                            <span className="grid size-10 place-items-center rounded-pill bg-danger numeric text-app-label font-bold text-danger-ink">
                              {i + 1}
                            </span>
                          </span>,
                        )}
                        {actions(
                          s,
                          { slot: "damage", zone: m.zone, caption: null },
                          name,
                        )}
                      </li>
                    );
                  })}
                  {strays.map((p) => {
                    const name = photoName(p);
                    return (
                      <li
                        key={p.id}
                        className="grid min-w-0 content-start gap-2"
                      >
                        {picture(
                          { state: "sent", id: p.id, thumb: p.thumb },
                          name,
                          null,
                        )}
                        <button
                          type="button"
                          aria-label={`Quitar la foto: ${name}`}
                          className={quiet}
                          onClick={() => void remove(p.id, name)}
                        >
                          <Trash
                            aria-hidden="true"
                            weight="bold"
                            className="size-4"
                          />
                          Quitar
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            )}

            <fieldset className="grid gap-3">
              <legend
                className={cn(
                  legendClass,
                  "flex w-full items-baseline justify-between gap-3",
                )}
              >
                <span>
                  Otras fotos{" "}
                  <span className="font-semibold text-ink-muted">
                    (opcional)
                  </span>
                </span>
                <span className="numeric text-app-label font-semibold text-ink-muted">
                  {extras} de {EXTRA_PHOTOS_MAX}
                </span>
              </legend>
              {(extrasSaved.length > 0 || extrasOnWay.length > 0) && (
                <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
                  {extrasSaved.map((p) => {
                    const name = p.caption ?? "Otra foto";
                    const s: Shown = {
                      state: "sent",
                      id: p.id,
                      thumb: p.thumb,
                    };
                    return (
                      <li
                        key={p.id}
                        className="grid min-w-0 content-start gap-2"
                      >
                        {picture(s, name, null)}
                        {actions(
                          s,
                          { slot: "extra", zone: null, caption: p.caption },
                          name,
                        )}
                      </li>
                    );
                  })}
                  {extrasOnWay.map((i) => {
                    const name = i.caption ?? "Otra foto";
                    const s = shownOf(i, undefined);
                    return (
                      <li
                        key={i.key}
                        className="grid min-w-0 content-start gap-2"
                      >
                        {picture(s, name, null)}
                        {actions(
                          s,
                          { slot: "extra", zone: null, caption: i.caption },
                          name,
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {extras < EXTRA_PHOTOS_MAX && (
                <div className="grid gap-2 sm:flex sm:items-start">
                  <PhotoCaption
                    ref={captionField}
                    id={id("leyenda")}
                    value={caption}
                    onValue={(v) => {
                      setCaption(v);
                      if (v.trim()) setCaptionMissing(false);
                    }}
                    missing={captionMissing}
                    onEnter={addExtra}
                    placeholder="Ej.: Llanta de repuesto"
                  />
                  <button
                    type="button"
                    aria-disabled={noneOn || undefined}
                    aria-describedby={noneOn ? id("nota") : undefined}
                    className={cn(
                      quiet,
                      "min-h-tap-lg flex-none px-5 sm:mt-beside-field sm:w-auto",
                    )}
                    onClick={addExtra}
                  >
                    <Plus
                      aria-hidden="true"
                      weight="bold"
                      className="size-4.5"
                    />
                    Agregar foto
                  </button>
                </div>
              )}
            </fieldset>
          </div>
        </div>

        {/* Without the scripts the five go on, with nothing to excuse. */}
        <div className={cn(!live && five && "invisible noscript:hidden")}>
          {noneChoice}
        </div>
      </div>
    </PhotoViewer>
  );
}
