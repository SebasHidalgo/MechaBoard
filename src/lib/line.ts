// A history line in pieces: a name the viewer may open is a link (docs/design-system.md, "History lines").
export type Part = string | { text: string; href?: string; plate?: true };
export type Line = Part[];

/** A name, linked only when there is a page the viewer may open. */
export const linked = (text: string, href: string | null | undefined): Part =>
  href ? { text, href } : text;

/** A plate, in its own face wherever it shows (docs/design-system.md, "Type"). */
export const plated = (text: string, href?: string | null): Part => ({
  text,
  plate: true,
  ...(href && { href }),
});

/** Builds a line from a template: `line\`${actor} agregó ${vehicle}.\``. */
export function line(strings: TemplateStringsArray, ...parts: Part[]): Line {
  const out: Line = [];
  const push = (p: Part) => {
    const last = out.at(-1);
    if (typeof p === "string" && typeof last === "string")
      out[out.length - 1] = last + p;
    else if (p !== "") out.push(p);
  };
  strings.forEach((s, i) => {
    push(s);
    if (i < parts.length) push(parts[i]);
  });
  return out;
}

// What a field the page has no name for is called.
const OTHER_FIELD = "otro dato";
const listed = new Intl.ListFormat("es", { type: "conjunction" });

/** The fields a trail names, in words; its keys never show. */
export const fieldsNamed = (
  detail: string | null,
  names: Record<string, string>,
) =>
  listed.format([
    ...new Set((detail ?? "").split(",").map((f) => names[f] ?? OTHER_FIELD)),
  ]);

/** An event newer than this page (docs/deploy.md, §5.1): said in words, never by its key. */
export const unknownEvent = (actor: Part): Line =>
  line`${actor} hizo un cambio que esta página todavía no sabe nombrar.`;

/** A member's row in Equipo, for the roles that see it. */
export const memberHref = (profileId: string) =>
  `/app/ajustes/equipo#persona-${profileId}`;
