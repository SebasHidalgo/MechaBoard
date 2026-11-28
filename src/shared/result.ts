// What every server action answers. A refusal carries a message for the person and, for a form,
// the message of each field that did not pass.
export type FieldErrors = Partial<Record<string, string>>;
export type ActionResult<T = null> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      fieldErrors?: FieldErrors;
      // The form's text fields as they were sent, for the form to show again.
      values?: Record<string, string>;
      // The page is from an older version (src/lib/stale-action.ts): only a reload helps.
      stale?: true;
    };
