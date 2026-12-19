/** A text matched as itself inside a RegExp. */
export const literal = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
