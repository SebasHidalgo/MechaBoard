/** Before the scripts, Enter in a field clicks the form's first submit button: this one saves, ahead of «Ver marcas» and the like (docs/forms.md); `form` when it stands outside its form, ahead of buttons that send it too. */
export function DefaultSubmit({ form }: { form?: string }) {
  return (
    <button
      type="submit"
      form={form}
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
    />
  );
}
