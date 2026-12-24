// The names' page of a make (docs/f2.md, "The catalog"): at a name, with its «Corregir» open.
export const nameId = (name: string) => `nombre-${name}`;
export const namesHref = (
  make: string,
  { name, correcting }: { name?: string; correcting?: boolean } = {},
) =>
  `/admin/catalogo/nombres?marca=${make}${correcting && name ? `&corregir=${name}` : ""}${name ? `#${nameId(name)}` : ""}`;
