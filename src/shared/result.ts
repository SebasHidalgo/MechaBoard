// What every server action answers.
export type FieldErrors = Partial<Record<string, string>>;
// A refusal's toast variant when it is not an error (docs/design-system.md, "Messages").
export type Tone = "warning" | "info";
// The record a refusal points to, as «Usar ese cliente» needs it (docs/f2.md, R2).
export type Existing = { field: string; id: string; name: string | null };
export type ActionResult<T = null> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: string;
      fieldErrors?: FieldErrors;
      tone?: Tone;
      // The form's text fields as they were sent, for the form to show again.
      values?: Record<string, string>;
      // The page is from an older version (src/lib/stale-action.ts): only a reload helps.
      stale?: true;
      // The row a dialog acted on changed elsewhere: the page shows it as it is now, the dialog closes.
      rowChanged?: true;
      // Something was saved anyway (an invitation whose email did not go out): the form has nothing left unsaved.
      changed?: true;
      existing?: Existing;
      // Posted before the scripts and carried to the form's page, with what was sent when it could be kept (docs/forms.md).
      carried?: true;
      // «Ver marcas» and the like before the scripts: the form's page again, with what was typed (docs/forms.md).
      reloaded?: true;
    };
