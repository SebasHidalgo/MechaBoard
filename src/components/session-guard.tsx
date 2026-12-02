"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { PERSON_PAGES, SHOP_PAGES, SIGN_IN_PAGES } from "@/shared/paths";

// Shared computers: no document keeps a person's or a shop's pages past their end (docs/tenancy.md, "Shared computers").
const CHANNEL = "mechaboard-sesion";

// The router keeps up to three earlier pages hidden in the document; these say whose they were.
let showedPerson = false;
let showedShop = false;
const freshIfPerson = () => {
  if (showedPerson) location.reload();
};

export function SessionGuard() {
  const path = usePathname();
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = freshIfPerson;
    // Back from the browser's cache: the server says again what may be shown.
    const back = (e: PageTransitionEvent) => e.persisted && freshIfPerson();
    addEventListener("pageshow", back);
    return () => {
      channel.close();
      removeEventListener("pageshow", back);
    };
  }, []);
  useEffect(() => {
    const shop = SHOP_PAGES.test(path);
    const signIn = SIGN_IN_PAGES.test(path);
    showedShop ||= shop;
    showedPerson ||= PERSON_PAGES.test(path);
    // Only a browser without a session sees sign-in: every other tab leaves the person's pages.
    if (signIn) {
      const channel = new BroadcastChannel(CHANNEL);
      channel.postMessage("sin-sesion");
      channel.close();
    }
    if ((signIn && showedPerson) || (!shop && showedShop)) location.reload();
  }, [path]);
  return null;
}
