// The e2e server builds every link from this APP_URL. Each spec opens a link's path on its own
// device, which reaches the server under another name (mechaboard.lan, 127.0.0.1).
export const APP_URL = "https://www.mechaboard.test";

export function pathOf(link: string) {
  if (!link.startsWith(`${APP_URL}/`))
    throw new Error(`Not built from APP_URL: ${link}`);
  return link.slice(APP_URL.length);
}
