import {
  useCallback,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from "react";

const never = () => () => {};

// False in the server's HTML and while React takes the page over; true once its scripts run.
export const useHydrated = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

/** The browser's own field, focused as the scripts take the page over: the focus goes on to the one that takes its place. Its ref, which looks before the field changes: Chrome drops the focus of a date that turns hidden. */
export function useFocusHandedOver<T extends HTMLElement>(
  live: boolean,
  ownRef: RefObject<T | null>,
  ours: RefObject<HTMLElement | null>,
) {
  const had = useRef(false);
  useLayoutEffect(() => {
    if (live && had.current) ours.current?.focus();
    had.current = false;
  }, [live, ours]);
  return useCallback(
    (el: T | null) => {
      ownRef.current = el;
      return () => {
        had.current = !live && document.activeElement === el;
        ownRef.current = null;
      };
    },
    [live, ownRef],
  );
}

/** The same for fields the scripts take out of the page: the ref for them, which lets go before they leave, and the text goes on at its end. */
export function useFocusTakenOver(
  live: boolean,
  ours: RefObject<HTMLInputElement | null>,
) {
  const had = useRef(false);
  useLayoutEffect(() => {
    if (!live || !had.current) return;
    had.current = false;
    const { current: field } = ours;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, [live, ours]);
  return useCallback(
    (el: HTMLElement | null) => () => {
      if (el && document.activeElement === el) had.current = true;
    },
    [],
  );
}
