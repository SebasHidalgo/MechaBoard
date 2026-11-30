// The e2e server builds every link on this; a spec opens only the path, under its own host name.
export const APP_URL = "https://www.mechaboard.test";

export function pathOf(link: string) {
  if (!link.startsWith(`${APP_URL}/`))
    throw new Error(`Not built from APP_URL: ${link}`);
  return link.slice(APP_URL.length);
}
