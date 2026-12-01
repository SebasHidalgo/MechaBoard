// Personal data in free text, hidden: emails, IPs, phones, codes and tokens; UUIDs (ids) stay.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERSONAL: [RegExp, string | ((m: string) => string)][] = [
  [/[^\s@<>()[\]"'`,;:=]+@[^\s@<>()[\]"'`,;:=]+\.[a-z]{2,}/gi, "<email>"],
  [/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/g, "<ip>"],
  [/(?<![\w:])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{1,4}(?![\w:])/gi, "<ip>"],
  [/(?<![\w-])(?:\+?506[ -]?)?\d{4}[ -]?\d{4}(?![\w-])/g, "<phone>"],
  [/(?<![\w.:/-])\d{6}(?![\w.:/-])/g, "<code>"],
  [/[\w-]{32,}/g, (m) => (UUID.test(m) ? m : "<token>")],
];

export function scrub(text: string) {
  return PERSONAL.reduce<string>(
    (t, [pattern, to]) =>
      t.replace(pattern, typeof to === "string" ? () => to : to),
    text,
  );
}
