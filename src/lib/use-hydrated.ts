import { useLayoutEffect, useSyncExternalStore, type RefObject } from "react";

const never = () => () => {};

// False in the server's HTML and while React takes the page over; true once its scripts run.
export const useHydrated = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

/** The browser's own field, focused as the scripts take the page over: the focus goes on to the one that takes its place. */
export const useFocusHandedOver = (
  live: boolean,
  own: RefObject<HTMLElement | null>,
  ours: RefObject<HTMLElement | null>,
) =>
  useLayoutEffect(() => {
    if (live && own.current && document.activeElement === own.current)
      ours.current?.focus();
  }, [live, own, ours]);
