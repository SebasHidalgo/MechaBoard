import { useCallback, useSyncExternalStore } from "react";

/** Whether a media query matches, followed as it changes; false in the server's HTML. */
export function useMedia(query: string) {
  const heard = useCallback(
    (changed: () => void) => {
      const media = matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(
    heard,
    () => matchMedia(query).matches,
    () => false,
  );
}
