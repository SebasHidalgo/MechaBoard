"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { BASE } from "@/lib/form-changes";
import type { ActionResult } from "@/shared/result";

// What a form keeps (docs/forms.md, "What's kept when you leave"): its values across a reload, nothing once the person leaves; unsaved changes ask first.

type Answer = ActionResult<never> | null;
// How a form saves before the page leaves («Guardar y salir», F2-I3): it goes to `to` itself once saved.
type SaveFirst = (to: string) => void;
type Typed = Record<string, string>;
const Kept = createContext<{
  answer: Answer;
  saved: () => void;
  changed: () => void;
  dirty: () => boolean;
  saveFirst: (save: SaveFirst | null) => void;
  waiting: boolean;
  from?: Typed;
  typed?: Typed;
  again: (typed?: Typed, left?: Typed) => void;
}>({
  answer: null,
  saved: () => {},
  changed: () => {},
  dirty: () => false,
  saveFirst: () => {},
  waiting: false,
  again: () => {},
});

/** The answer the page carried here (src/server/actions/carry.ts) until the person leaves, `saved` for an answer in place, `changed` for fields drawn otherwise by one, `dirty` for a way out that is not a link, and `saveFirst` for a form the leave prompt can save. Someone else's save (docs/forms.md): `waiting` while it can't be drawn over what is typed, `from` the older save a draft was typed over, `again` to draw the newest, with `typed` over it: sent at once, unless `left` says which of it stays typed and not saved. */
export const useKept = () => useContext(Kept);

// A form's values carried to another address of the same flow (`carry`), until it shows again or the flow is left.
const carried = new Map<string, Draft>();
/** The flow is left: nothing carried comes back. */
export const forgetCarried = () => carried.clear();
// The page's kept forms, so one out of sight leaves a link to one on screen with changes.
const onPage = new Set<{ form: HTMLFormElement; dirty: () => boolean }>();
const shown = (form: HTMLFormElement) => form.getClientRects().length > 0;

const PREFIX = "mechaboard:borrador:";
// Only what a person typed or chose: never a token or a hidden value.
const KEPT_TYPES =
  /^(text|tel|email|search|url|number|radio|checkbox|select-one|textarea)$/;

// How long after a finger lets go its click may come.
const TAP_MS = 300;
// The button that saves: the focus on it is on no field, and stays on it.
const SAVES = "[type=submit]:not([hidden], [aria-hidden=true])";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Draft = [name: string, value: string, checked?: boolean][];
// A draft stored for a reload: what was typed, and the save it was typed over.
type Stored = { typed: Draft; from: Typed };

// all: a field disabled too, as one waiting for another is after the scripts and not before.
const fieldsOf = (form: HTMLFormElement, all = false) =>
  [...form.elements].filter(
    (e): e is Field =>
      "name" in e &&
      !!(e as Field).name &&
      KEPT_TYPES.test((e as Field).type) &&
      (all || !(e as Field).disabled),
  );

const isToggle = (f: Field): f is HTMLInputElement =>
  f instanceof HTMLInputElement &&
  (f.type === "radio" || f.type === "checkbox");

const read = (form: HTMLFormElement): Draft =>
  fieldsOf(form).map((f) =>
    isToggle(f) ? [f.name, f.value, f.checked] : [f.name, f.value],
  );

// The save the form was drawn from, as it sends it (docs/forms.md, "Someone else's save"); empty for one that edits nothing saved.
const fromOf = (form: HTMLFormElement): Typed =>
  Object.fromEntries(
    [...form.elements].flatMap((e) =>
      e instanceof HTMLInputElement &&
      e.type === "hidden" &&
      (e.name === "revision" || e.name.startsWith(BASE))
        ? [[e.name, e.value.replace(/\r\n/g, "\n")]]
        : [],
    ),
  );
const sameSave = (a: Typed, b: Typed) =>
  Object.keys(b).every((k) => !k.startsWith(BASE) || a[k] === b[k]);

// What the page rendered, whenever its scripts arrived: a change is measured from it.
const given = (f: Field) =>
  f instanceof HTMLSelectElement
    ? ((
        [...f.options].find((o) => o.defaultSelected) ??
        [...f.options].find((o) => !o.disabled)
      )?.value ?? "")
    : f.defaultValue;

// A masked field without its mask's separators: the page's 88881234 is the «8888-1234» shown.
const plain = (f: Field, value: string) =>
  f.hasAttribute("data-masked")
    ? value.replace(/[\s-]/g, "").toUpperCase()
    : value;

// empty: fields drawn with something typed that is not saved.
const print = (form: HTMLFormElement, rendered = false, empty: Typed = {}) =>
  JSON.stringify(
    fieldsOf(form, true).map((f) =>
      isToggle(f)
        ? [f.name, f.value, rendered ? f.defaultChecked : f.checked]
        : [
            f.name,
            rendered && f.name in empty
              ? ""
              : plain(f, rendered ? given(f) : f.value),
          ],
    ),
  );

const tell = (f: Field) => {
  f.dispatchEvent(new Event("input", { bubbles: true }));
  f.dispatchEvent(new Event("change", { bubbles: true }));
};

// In the form's own order: a type is chosen before its number is shaped by it. True while a field is not there yet or was just written.
function write(form: HTMLFormElement, draft: Draft): boolean {
  const fields = fieldsOf(form);
  let again = false;
  for (const [name, value, checked] of draft) {
    const f = fields.find(
      (x) => x.name === name && (checked === undefined || x.value === value),
    );
    if (!f) {
      again = true;
      continue;
    }
    if (checked !== undefined && isToggle(f)) {
      // A click, as React hears a toggle's change only from one; a radio is cleared by its group's chosen one.
      if (f.checked === checked || (f.type === "radio" && !checked)) continue;
      f.click();
      again = true;
    } else if (f.value !== value) {
      // The prototype's setter: React's own would hide the change from its onChange.
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(f),
        "value",
      )?.set?.call(f, value);
      tell(f);
      again = true;
    }
  }
  return again;
}

// Once React has drawn each round: a field that waits for another is there, and one the other's change started over (a canton, a model) is written again.
const ROUNDS = 4;

// This very page loaded again, not reached by a link: only then does a draft come back.
function reloaded() {
  const nav = performance.getEntriesByType("navigation")[0] as
    PerformanceNavigationTiming | undefined;
  if (nav?.type !== "reload") return false;
  const loaded = new URL(nav.name);
  return (
    loaded.pathname === location.pathname && loaded.search === location.search
  );
}

// Storage a browser may refuse (a private window's quota): a draft is a convenience.
const storage = {
  get: (key: string) => {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null) => {
    try {
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch {}
  },
  draft: (key: string): Stored | null => {
    try {
      const kept = JSON.parse(storage.get(key) ?? "null") as Stored | null;
      return Array.isArray(kept?.typed) && kept.from ? kept : null;
    } catch {
      return null;
    }
  },
  // Every draft but this page's own: left behind by a full load (a plain link, signing out).
  others: (mine: string) => {
    try {
      for (const key of Object.keys(sessionStorage))
        if (key.startsWith(PREFIX) && !key.startsWith(mine))
          sessionStorage.removeItem(key);
    } catch {}
  },
};

export function KeptForm({
  owner,
  name = "form",
  answer = null,
  keep = true,
  ask = true,
  saved = null,
  carry,
  children,
}: {
  // Whose draft it is (the person, and the shop if any): another never gets it back.
  owner: string;
  // Which of the page's forms, when it has more than one.
  name?: string;
  answer?: Answer;
  // False for what must not come back on a reload: a one-time code.
  keep?: boolean;
  // False for a step that saves nothing (sign-in): leaving asks nothing.
  ask?: boolean;
  // What the form shows as saved: a newer one draws the form again (docs/forms.md, "What a form shows").
  saved?: unknown;
  // The addresses that start so are the same flow's (a reception's other steps): going there carries the values, without asking.
  carry?: string;
  children: ReactNode;
}) {
  const [round, setRound] = useState(0);
  const [leaving, setLeaving] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // holds: drawn with values not saved yet (a refusal carried here, or this person's over a newer save).
  const live = useRef({
    dirty: false,
    touched: false,
    holds: false,
    saved: () => {},
    changed: () => {},
    again: (typed?: Typed, left?: Typed) => void [typed, left],
  });
  const [typed, setTyped] = useState<Typed>();
  // Of those, what stays typed over the save the person chose: emptied, nothing is unsaved.
  const [left, setLeft] = useState<Typed>();
  const [from, setFrom] = useState<Typed>();
  // The draft on its way back into the form drawn from its own save; the newer one is told once it is there.
  const resumed = useRef<Draft | null>(null);
  const [waiting, setWaiting] = useState(false);
  // A press on the form not let go yet: drawn again under it, its button would be gone before the click.
  const pressing = useRef(false);
  // What this drawing is for once it is on screen: sent at once, or only focused.
  const next = useRef<"send" | "focus" | null>(null);
  const drawn = useRef<HTMLFormElement | null>(null);
  // What the form on screen was drawn from: a form remembers its fields, so a newer save draws it again.
  const stamp = JSON.stringify(saved);
  const built = useRef(stamp);
  const redraw = useEffectEvent((over?: Typed, stays?: Typed) => {
    built.current = stamp;
    resumed.current = null;
    setWaiting(false);
    setTyped(over);
    setLeft(stays);
    setFrom(undefined);
    setRound((r) => r + 1);
  });
  // A draft typed over an older save than the page's: the form as it was, the newer one waiting.
  const resume = useEffectEvent((draft: Stored) => {
    resumed.current = draft.typed;
    built.current = "";
    setFrom(draft.from);
    setRound((r) => r + 1);
  });
  // Its own save: what is on screen is what was saved.
  const adopt = useEffectEvent(() => {
    built.current = stamp;
    setWaiting(false);
    setFrom(undefined);
  });
  // Never over what the person typed or sent, a draft brought back included: then it waits, said; in one of its fields with nothing typed, until they leave it.
  const follow = useEffectEvent(() => {
    if (resumed.current || pressing.current) return;
    const form = box.current?.querySelector("form:not([role=search])");
    if (built.current === stamp) return setWaiting(false);
    if (live.current.touched || live.current.dirty) return setWaiting(true);
    const at = document.activeElement;
    if (form?.contains(at)) {
      if (!at?.matches(SAVES)) return;
      next.current = "focus";
    }
    redraw();
  });
  const holding = useEffectEvent(() =>
    round === 0 ? answer?.ok === false && !!answer.values : !!typed && !left,
  );
  const unsaved = useEffectEvent(() => left);
  const pendingLeave = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const router = useRouter();
  const saveFirst = useRef<SaveFirst | null>(null);
  const [savesFirst, setSavesFirst] = useState(false);
  // The same functions all along: a form's effect that names one never runs again for a newer save.
  const doSaved = useCallback(() => live.current.saved(), []);
  const doChanged = useCallback(() => live.current.changed(), []);
  const isDirty = useCallback(() => live.current.dirty, []);
  const again = useCallback(
    (over?: Typed, stays?: Typed) => live.current.again(over, stays),
    [],
  );
  const setSaveFirst = useCallback((save: SaveFirst | null) => {
    saveFirst.current = save;
    setSavesFirst(save !== null);
  }, []);
  const kept = useMemo(
    () => ({
      answer: round === 0 ? answer : null,
      saved: doSaved,
      changed: doChanged,
      dirty: isDirty,
      saveFirst: setSaveFirst,
      waiting,
      from,
      typed,
      again,
    }),
    [
      round,
      answer,
      waiting,
      from,
      typed,
      doSaved,
      doChanged,
      isDirty,
      setSaveFirst,
      again,
    ],
  );

  useEffect(() => {
    // Shown again before the leave ran (React's double run in development): nothing left.
    clearTimeout(pendingLeave.current);
    // A search beside the form (a vehicle's owner) is not what it keeps.
    const form = box.current?.querySelector<HTMLFormElement>(
      "form:not([role=search])",
    );
    if (!form) return;
    // A form drawn anew is untouched; one shown again keeps what the person did to it.
    if (form !== drawn.current) {
      live.current.touched = false;
      live.current.holds = holding();
    }
    drawn.current = form;
    const page = `${PREFIX}${owner}:${location.pathname}:`;
    storage.others(page);
    const key = `${page}${name}`;
    const carriedKey = carry && `${owner}:${carry}:${name}`;
    let base = print(form, true, unsaved());
    let later: ReturnType<typeof setTimeout> | undefined;
    const restore = (draft: Draft, done = () => {}) => {
      const again = (n: number) => {
        if (write(form, draft) && n > 0)
          later = setTimeout(() => again(n - 1), 0);
        else done();
      };
      again(ROUNDS);
    };
    const back = carriedKey ? carried.get(carriedKey) : undefined;
    const older = round > 0 ? resumed.current : null;
    if (older) {
      live.current.touched = true;
      restore(older, () => {
        resumed.current = null;
        follow();
      });
    } else if (carriedKey && back) {
      carried.delete(carriedKey);
      restore(back);
    } else if (keep && round === 0 && reloaded() && print(form) === base) {
      // Typed or chosen before the scripts arrived: what is on screen wins over the draft.
      const draft = storage.draft(key);
      if (draft && !sameSave(draft.from, fromOf(form))) return resume(draft);
      if (draft) restore(draft.typed);
    } else storage.set(key, null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = (e?: Event) => {
      if (e) live.current.touched = true;
      live.current.dirty = live.current.holds || print(form) !== base;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const draft: Stored = { typed: read(form), from: fromOf(form) };
        storage.set(
          key,
          keep && live.current.dirty ? JSON.stringify(draft) : null,
        );
      }, 250);
    };
    live.current.changed = () => changed();
    live.current.saved = () => {
      base = print(form);
      live.current.dirty = false;
      live.current.touched = false;
      live.current.holds = false;
      storage.set(key, null);
      adopt();
    };
    live.current.again = (over, stays) => {
      next.current = over && !stays ? "send" : "focus";
      redraw(over, stays);
    };
    const me = { form, dirty: () => ask && live.current.dirty };
    onPage.add(me);
    const onClick = (e: MouseEvent) => {
      if (!ask || !live.current.dirty) return;
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement)) return;
      if (a.target || a.hasAttribute("download")) return;
      // The form's own answer («Usar ese cliente»): the person chose to drop it.
      if (a.hasAttribute("data-leaves-form")) return;
      // Another view around the form that keeps it on screen (step 2's change of owner).
      if (a.hasAttribute("data-keeps-form")) return;
      const to = new URL(a.href);
      if (to.origin !== location.origin) return;
      if (to.pathname === location.pathname && to.search === location.search)
        return;
      // Out of sight (step 2 behind «Cliente nuevo»): the form on screen with changes asks instead.
      const asks = [...onPage].some(
        (o) => o !== me && o.dirty() && shown(o.form),
      );
      if (asks && !shown(form)) return;
      if (
        carry &&
        carriedKey &&
        `${to.pathname}${to.search}`.startsWith(carry)
      ) {
        carried.set(carriedKey, read(form));
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      setLeaving(`${to.pathname}${to.search}${to.hash}`);
    };
    // The focus gone from the form: a newer save that waited for it draws it now.
    const blurred = () => setTimeout(() => follow(), 0);
    const typing = (e: Event) => {
      changed(e);
      follow();
    };
    // Sent as it is on screen, typed or not: what it was drawn from stays until the answer.
    const sent = () => {
      live.current.touched = true;
    };
    form.addEventListener("input", typing);
    form.addEventListener("change", typing);
    form.addEventListener("submit", sent);
    form.addEventListener("focusout", blurred);
    let letGo: ReturnType<typeof setTimeout> | undefined;
    const down = () => {
      clearTimeout(letGo);
      pressing.current = true;
    };
    // A finger's click comes after it lets go; a mouse's, with it.
    const up = (e: PointerEvent) => {
      if (!pressing.current) return;
      clearTimeout(letGo);
      letGo = setTimeout(
        () => {
          pressing.current = false;
          follow();
        },
        e.type === "pointerup" && e.pointerType !== "mouse" ? TAP_MS : 0,
      );
    };
    form.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    document.addEventListener("click", onClick, true);
    // Typed before the scripts arrived: already a change.
    changed();
    follow();
    // The dialog that chose this, or the button it was on, went with the form before: the focus comes to the one drawn.
    if (next.current)
      form.querySelector<HTMLElement>(SAVES)?.focus({ preventScroll: true });
    if (next.current === "send") form.requestSubmit();
    next.current = null;
    return () => {
      clearTimeout(timer);
      clearTimeout(later);
      clearTimeout(letGo);
      form.removeEventListener("input", typing);
      form.removeEventListener("change", typing);
      form.removeEventListener("submit", sent);
      form.removeEventListener("focusout", blurred);
      form.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      pressing.current = false;
      document.removeEventListener("click", onClick, true);
      onPage.delete(me);
      // Hidden by the router (Activity) or gone: the next visit starts empty.
      pendingLeave.current = setTimeout(() => {
        storage.set(key, null);
        redraw();
      }, 0);
    };
  }, [owner, name, round, keep, ask, carry]);
  // A newer save while the form is on screen (a live update, another session's save).
  useEffect(() => follow(), [stamp]);
  const go = (to: string | null) => {
    live.current.dirty = false;
    if (to) router.push(to);
  };

  return (
    <Kept.Provider value={kept}>
      <div ref={box} key={round} className="contents">
        {children}
      </div>
      <ConfirmDialog
        open={leaving !== null}
        onOpenChange={(open) => {
          if (!open) setLeaving(null);
        }}
        {...(savesFirst
          ? {
              eyebrow: "Cambios sin guardar",
              title: "¿Guarda los cambios antes de salir?",
              description: "Si sale sin guardar, se pierden.",
              confirmLabel: "Guardar y salir",
              other: {
                label: "Salir sin guardar",
                onSelect: () => go(leaving),
              },
            }
          : {
              eyebrow: "Se pierden los cambios",
              title: "Tiene cambios sin guardar. ¿Salir sin guardar?",
              confirmLabel: "Salir",
            })}
        cancelLabel="Seguir editando"
        onSuccess={() => {
          const save = saveFirst.current;
          if (save && leaving) save(leaving);
          else go(leaving);
        }}
      />
    </Kept.Provider>
  );
}
