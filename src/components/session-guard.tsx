"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect } from "react";
import {
  PERSON_PAGES,
  SHOP_PAGES,
  SIGN_IN_PAGES,
  SIGN_OUT,
} from "@/shared/paths";

// Shared computers: no document keeps a person's or a shop's pages past their end (docs/tenancy.md, "Shared computers").
const CHANNEL = "mechaboard-sesion";

// The router keeps up to three earlier pages hidden in the document; these say whose they were.
let showedPerson = false;
let showedShop = false;
let shownShopId: string | null = null;
let listening = false;

// A new document, by GET: a reload could post a form again, and a hash alone loads nothing.
function fresh() {
  const url = new URL(location.href);
  url.hash = "";
  location.replace(url);
}

// Blank until a new document replaces it: what the browser restores, or snaps for a back swipe, shows no one.
const hide = () => {
  document.documentElement.style.visibility = "hidden";
};
const show = () => {
  document.documentElement.style.visibility = "";
};
// A sign-out still here by then was stopped or never answered: the page comes back.
const SIGN_OUT_STUCK_MS = 10_000;

// Only once a person's page was shown, so a public page never holds a channel open.
function listen() {
  if (listening) return;
  listening = true;
  new BroadcastChannel(CHANNEL).onmessage = fresh;
  // Into the browser's cache blank; back from it, the server says again what may be shown.
  addEventListener("pagehide", (e) => e.persisted && hide());
  addEventListener("pageshow", (e) => e.persisted && fresh());
  addEventListener("submit", (e) => {
    const form = e.target;
    if (
      form instanceof HTMLFormElement &&
      new URL(form.action).pathname === SIGN_OUT
    ) {
      hide();
      setTimeout(show, SIGN_OUT_STUCK_MS);
    }
  });
}

export function SessionGuard() {
  const path = usePathname();
  // A layout effect: it runs before any page's own effects, so the address still holds its ?aviso=.
  useLayoutEffect(() => {
    const person = PERSON_PAGES.test(path);
    const shop = SHOP_PAGES.test(path);
    // Only a browser without a session sees sign-in: every other tab leaves the person's pages.
    if (SIGN_IN_PAGES.test(path)) {
      const channel = new BroadcastChannel(CHANNEL);
      channel.postMessage("sin-sesion");
      channel.close();
    }
    if ((showedPerson && !person) || (showedShop && !shop)) return fresh();
    showedPerson ||= person;
    showedShop ||= shop;
    if (showedPerson) listen();
  }, [path]);
  return null;
}

/** On every shop page: another shop's pages in this document go with a new one. */
export function ShopShown({ shopId }: { shopId: string }) {
  useLayoutEffect(() => {
    if (shownShopId !== null && shownShopId !== shopId) return fresh();
    shownShopId = shopId;
  }, [shopId]);
  return null;
}
