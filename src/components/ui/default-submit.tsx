/** Before the scripts, Enter in a field clicks the form's first submit button: this one saves, ahead of «Ver marcas» and the like (docs/forms.md). */
export function DefaultSubmit() {
  return (
    <button
      type="submit"
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
    />
  );
}
