import "server-only";
import { brand } from "@/lib/brand";
import { color } from "@/lib/tokens";

// The app's emails share one look: the sign-in code email's card, vermilion band and Arial.

export const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export const longDay = new Intl.DateTimeFormat("es-CR", {
  dateStyle: "long",
  timeZone: "America/Costa_Rica",
});

const FONT = "font-family: Arial, Helvetica, sans-serif;";

// Lines of small grey print, each already escaped; `end` is the space after the last.
export const small = (lines: string[], end = 24) =>
  lines
    .map(
      (l, i) =>
        `<p style="margin: 0 0 ${i === lines.length - 1 ? end : 6}px; font-size: 14px; line-height: 1.5; color: ${color.inkMuted}">${l}</p>`,
    )
    .join("\n                ");

// A link or an address, escaped, that may wrap before a slash, dot, "@" or sign, never inside a word.
const breakable = (text: string) =>
  text
    .split(/(?=[@.?#&=])|(?<=[^/])(?=\/)/)
    .map(esc)
    .join("<wbr>");

// The link in full, for a mail app that shows no button; only a run longer than the line (the token) breaks inside.
export const linkLine = (link: string) =>
  `${small(["Si el botón no abre, copie este enlace:"], 6)}
                <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.5; word-wrap: break-word; overflow-wrap: anywhere"><a href="${esc(link)}" style="color: ${color.ink}">${breakable(link)}</a></p>`;

export const button = (
  link: string,
  text: string,
) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin: 0 0 20px">
                  <tr>
                    <td style="background: ${color.accent}; border: 2px solid ${color.ink}; border-radius: 9999px">
                      <a href="${esc(link)}" style="display: inline-block; padding: 14px 22px; ${FONT} font-size: 17px; font-weight: 700; color: ${color.ink}; text-decoration: none">${esc(text)}</a>
                    </td>
                  </tr>
                </table>`;

// The page around an email's own content, already escaped.
export function mailPage(title: string, content: string) {
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>${esc(title)}</title>
  </head>
  <body style="margin: 0; padding: 0; background: ${color.surface}">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background: ${color.surface}">
      <tr>
        <td align="center" style="padding: 24px 12px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 480px; background: ${color.surfaceRaised}; border: 2px solid ${color.ink}; border-radius: 20px">
            <tr>
              <td style="height: 12px; background: ${color.accent}; border-bottom: 2px solid ${color.ink}; border-radius: 18px 18px 0 0; font-size: 0; line-height: 0">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding: 28px 28px 8px; ${FONT} color: ${color.ink}">
                <p style="margin: 0 0 20px; font-size: 22px; font-weight: 900; letter-spacing: -0.5px">${esc(brand.name)}</p>
                ${content}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export const heading = (text: string) =>
  `<h1 style="margin: 0 0 8px; font-size: 24px; line-height: 1.2; font-weight: 800">${text}</h1>`;
export const lead = (html: string) =>
  `<p style="margin: 0 0 20px; font-size: 16px; line-height: 1.5; color: ${color.inkMuted}">${html}</p>`;
export const strong = (text: string) =>
  `<b style="color: ${color.ink}">${esc(text)}</b>`;
export const strongAddress = (address: string) =>
  `<b style="color: ${color.ink}">${breakable(address)}</b>`;
