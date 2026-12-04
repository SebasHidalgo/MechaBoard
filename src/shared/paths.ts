// Pages that show a signed-in person; the proxy sends anyone else to sign in (src/proxy.ts).
export const PERSON_PAGES =
  /^\/(app|sin-taller|elegir-taller|invitacion|admin|entrar\/nombre)(\/|$)|^\/registro\/?$/;

// The active shop's pages.
export const SHOP_PAGES = /^\/app(\/|$)/;

// Administración's pages: the admin's only place (docs/tenancy.md, "The platform operator").
export const ADMIN_PAGES = /^\/admin(\/|$)/;

// Where a shop is used, opened or joined: never the admin's.
export const SHOP_AREAS =
  /^\/(app|sin-taller|elegir-taller|crear-taller|registro|invitacion)(\/|$)/;

// Sign-in itself: the proxy shows it only to a browser without a session.
export const SIGN_IN_PAGES = /^\/entrar(\/codigo)?\/?$/;

// Signing out: a form posted here, a full page load (src/app/auth/salir).
export const SIGN_OUT = "/auth/salir";
