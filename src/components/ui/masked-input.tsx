"use client";

import { useEffect, useLayoutEffect, useRef, type ComponentProps } from "react";
import { edit, shape, writtenMax, type FieldFormat } from "@/lib/input-format";
import { Input } from "./input";

// A field formatted as it is typed (docs/forms.md, "Formatting as you type"): the browser's own value, shaped; plain before the scripts.

type Kept = { value: string; caret: number };

// The prototype's setter: React's own would hide the change from its onChange.
const writeValue = (el: HTMLInputElement, value: string) =>
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.call(el, value);

/** The keyboard and length a format wants: passports in capitals, digits on a number pad. */
export function maskProps(format: FieldFormat) {
  return {
    ...keyboard(format),
    maxLength: writtenMax(format),
    "data-masked": "",
  };
}

function keyboard(format: FieldFormat) {
  if (format.kind === "phone")
    return { type: "tel", inputMode: "tel", autoCapitalize: "off" } as const;
  if (format.kind === "km")
    return {
      type: "text",
      inputMode: "numeric",
      autoCapitalize: "off",
    } as const;
  if (format.kind !== "id" || format.type === "passport")
    return {
      type: "text",
      inputMode: "text",
      autoCapitalize: "characters",
    } as const;
  if (format.type === null)
    return { type: "text", inputMode: "text", autoCapitalize: "off" } as const;
  return { type: "text", inputMode: "numeric", autoCapitalize: "off" } as const;
}

/** The mask on any input, through its ref; its other attributes are maskProps'. */
export function useMask(
  format: FieldFormat,
  // A value past the field's limit after a paste: its words, or null once it fits.
  onProblem?: (problem: string | null) => void,
) {
  const ref = useRef<HTMLInputElement>(null);
  const live = useRef({ format, onProblem });
  useLayoutEffect(() => {
    live.current = { format, onProblem };
  });
  const reshape = useRef<() => void>(() => {});

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const past: Kept[] = [];
    let future: Kept[] = [];
    let last: Kept = { value: el.value, caret: el.value.length };
    let ours = false;
    // Writes a value, keeps the caret, and tells the form as typing would.
    const put = (next: Kept, problem: string | null, remember = true) => {
      if (remember && last.value !== next.value) {
        past.push(last);
        future = [];
      }
      writeValue(el, next.value);
      if (document.activeElement === el)
        el.setSelectionRange(next.caret, next.caret);
      last = next;
      ours = true;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      ours = false;
      live.current.onProblem?.(problem);
    };
    const problemOf = (value: string) =>
      shape(live.current.format, value, value.length, false).problem;
    const undo = (redo: boolean) => {
      const to = (redo ? future : past).pop();
      if (!to) return;
      (redo ? past : future).push(last);
      put(to, problemOf(to.value), false);
    };
    // Unchanged, nothing is sent: the form's answer stays at the field.
    reshape.current = () => {
      const s = shape(live.current.format, el.value, el.value.length, true);
      if (s.value !== el.value)
        put({ value: s.value, caret: s.caret }, s.problem);
      else if (s.problem) live.current.onProblem?.(s.problem);
    };
    const onBeforeInput = (e: InputEvent) => {
      // Read only (a «none» that holds it, F2-H3): the mask writes nothing either.
      if (el.readOnly) return e.preventDefault();
      if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
        e.preventDefault();
        undo(e.inputType === "historyRedo");
        return;
      }
      const next = edit(
        live.current.format,
        {
          value: el.value,
          start: el.selectionStart ?? el.value.length,
          end: el.selectionEnd ?? el.value.length,
        },
        {
          type: e.inputType,
          data: e.data ?? e.dataTransfer?.getData("text/plain") ?? null,
        },
      );
      if (!next || !e.cancelable) return;
      e.preventDefault();
      if (!next.refused)
        put({ value: next.value, caret: next.caret }, next.problem);
    };
    // What beforeinput could not hold (autofill, a keyboard that composes): shaped after the fact.
    const onInput = (e: Event) => {
      // A keyboard still composing (Android, IME) is left alone until it ends.
      if (ours || (e as InputEvent).isComposing) return;
      e.stopImmediatePropagation();
      const type = (e as InputEvent).inputType ?? "";
      const pasted = type === "" || /Paste|Drop|Replacement/.test(type);
      const s = shape(
        live.current.format,
        el.value,
        el.selectionStart ?? el.value.length,
        pasted,
      );
      // Typing past the limit is refused here too.
      if (!pasted && s.problem && !problemOf(last.value))
        put(last, null, false);
      else put({ value: s.value, caret: s.caret }, s.problem);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || e.altKey || el.readOnly) return;
      if (key === "z" || key === "y") {
        e.preventDefault();
        undo(key === "y" || e.shiftKey);
      }
    };
    const onCompositionEnd = () => {
      const s = shape(
        live.current.format,
        el.value,
        el.selectionStart ?? el.value.length,
        true,
      );
      put({ value: s.value, caret: s.caret }, s.problem);
    };
    // A form reset (React's, after a save) starts the history again from what it put back.
    const form = el.form;
    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    const onReset = () => {
      resetTimer = setTimeout(() => {
        past.length = 0;
        future = [];
        last = { value: el.value, caret: el.value.length };
      }, 0);
    };
    el.addEventListener("beforeinput", onBeforeInput);
    el.addEventListener("input", onInput, true);
    el.addEventListener("keydown", onKeyDown);
    el.addEventListener("compositionend", onCompositionEnd);
    form?.addEventListener("reset", onReset);
    return () => {
      clearTimeout(resetTimer);
      el.removeEventListener("beforeinput", onBeforeInput);
      el.removeEventListener("input", onInput, true);
      el.removeEventListener("keydown", onKeyDown);
      el.removeEventListener("compositionend", onCompositionEnd);
      form?.removeEventListener("reset", onReset);
    };
  }, []);

  // A new format (another identification's type), and what the page or autofill left: shaped again.
  const kind =
    format.kind === "phone"
      ? `phone:${format.world}`
      : format.kind === "id"
        ? `id:${format.type}`
        : format.kind === "plate"
          ? `plate:${format.noPlate}`
          : format.kind;
  useEffect(() => {
    if (ref.current?.value) reshape.current();
  }, [kind]);

  return ref;
}

export function MaskedInput({
  format,
  onProblem,
  ...props
}: Omit<ComponentProps<"input">, "type" | "inputMode"> & {
  format: FieldFormat;
  onProblem?: (problem: string | null) => void;
}) {
  const ref = useMask(format, onProblem);
  return <Input ref={ref} {...maskProps(format)} {...props} />;
}
