// Pages that show a signed-in person; the proxy sends anyone else to sign in (src/proxy.ts).
export const PERSON_PAGES =
  /^\/(app|crear-taller|elegir-taller|invitacion|entrar\/nombre)(\/|$)/;

// The active shop's pages.
export const SHOP_PAGES = /^\/app(\/|$)/;

// Sign-in itself: the proxy shows it only to a browser without a session.
export const SIGN_IN_PAGES = /^\/entrar(\/codigo)?\/?$/;
