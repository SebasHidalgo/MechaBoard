// A history line in pieces: a name the viewer may open is a link (docs/design-system.md, "History lines").
export type Part = string | { text: string; href: string };
export type Line = Part[];

/** A name, linked only when there is a page the viewer may open. */
export const linked = (text: string, href: string | null | undefined): Part =>
  href ? { text, href } : text;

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

/** A member's row in Equipo, for the roles that see it. */
export const memberHref = (profileId: string) =>
  `/app/ajustes/equipo#persona-${profileId}`;
