import { useSyncExternalStore } from "react";

const never = () => () => {};

// False in the server's HTML and while React takes the page over; true once its scripts run.
export const useHydrated = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
