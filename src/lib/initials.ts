// The first letters of a person's first two words, for their avatar.
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toLocaleUpperCase(
    "es",
  );
}
