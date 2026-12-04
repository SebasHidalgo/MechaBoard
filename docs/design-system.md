# MechaBoard design system

Direction C · Pizarra. A daylight shop floor told from the customer's question, "¿Ya está mi carro?". Paper and floor neutrals, ink black, safety yellow, signal red and green, hazard stripes, Costa Rican plates, the order board and a WhatsApp thread.

Living guide: `/design` (dev route, needs `ENABLE_DEV_ROUTES=1`). Tokens: `src/app/globals.css`. TS mirror for three.js: `src/lib/tokens.ts`.

## Principles

1. **The shop is the interface.** Everything we draw exists in a real taller: plates, the whiteboard, tape on the floor, the yellow of safety paint, a phone with WhatsApp. No abstract decoration.
2. **Ink on paper, readable in the sun.** Near-black ink on warm paper; contrast far above AA by default. Colour is a signal, never a mood.
3. **Yellow means "look here", red means "late", green means "done".** One meaning each, everywhere.
4. **Square, heavy, honest.** 2–4 px ink borders, 3–8 px radii, no blur, no glass. Shadows only on physical objects (a phone, a note card).
5. **Numbers are the product.** Money, kilometres, times and plates use tabular figures and never wrap.
6. **Motion explains state change.** It is scroll-driven and reversible; nothing moves on its own to decorate.

## Tokens

All tokens live in one `@theme static` block in `src/app/globals.css` and generate Tailwind utilities (`bg-surface`, `text-ink-muted`, `border-border-strong`, `z-board`, `ease-standard`, `rounded-panel`, `text-app-body`, `p-app-md`, `min-h-tap`…). In plain CSS use `var(--color-…)`.

`tests/unit/tokens.test.ts` fails if any `.css/.ts/.tsx` under `src/` (outside the token file and the allowlisted three.js files) contains a raw hex colour (including Tailwind arbitrary `bg-[#fff]`), an `rgb()/hsl()/oklch()…` literal, or a numeric z-index (`z-index: 3`, `zIndex: 3`, `z-10`, `z-[5]`). It also checks `src/lib/tokens.ts` against the CSS and every contrast pair below.

### Colour roles

| Role           | Token                              | Value             | Use                                                                                             |
| -------------- | ---------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| Page           | `surface`                          | #f5f4ef           | page background (paper)                                                                         |
| Raised         | `surface-raised`                   | #ffffff           | cards, fields, board, plates                                                                    |
| Sunken         | `surface-sunken`                   | #e7e5dc           | shop floor, column heads                                                                        |
| Inverse        | `surface-inverse`                  | #0d0d0b           | ink sections, ink buttons                                                                       |
| Inverse hover  | `surface-inverse-hover`            | #2e2d29           | hover on ink                                                                                    |
| Chat in / out  | `surface-chat`, `surface-chat-out` | #eae6dd / #d9f2cc | WhatsApp thread only                                                                            |
| Device         | `device`                           | #2b2a26           | laptop base illustration                                                                        |
| Ink            | `ink`                              | #0d0d0b           | text, icons                                                                                     |
| Muted ink      | `ink-muted`                        | #46453f           | secondary text, placeholders                                                                    |
| Inverse ink    | `ink-inverse`, `ink-inverse-muted` | #f5f4ef / #b9b7ad | text on ink                                                                                     |
| Read receipt   | `ink-receipt`                      | #1a5fb4           | WhatsApp double tick only                                                                       |
| Accent         | `accent` / `accent-ink`            | #ffd000 / #0d0d0b | primary action, "yours", highlight. **Never text or a sole boundary on light surfaces (1.3:1)** |
| Heat           | `heat`                             | #ff4a12           | 3D glow and decoration only                                                                     |
| Border strong  | `border-strong`                    | #0d0d0b           | every control and card edge                                                                     |
| Border subtle  | `border-subtle`                    | #c9c6b9           | dividers only (1.7:1, never a control's only edge)                                              |
| Border inverse | `border-inverse`                   | #33322e           | dividers on ink                                                                                 |
| Success        | `success` / `success-ink`          | #0b7a3a / #ffffff | done, approved, verified                                                                        |
| Warning        | `warning` / `warning-ink`          | #ffd000 / #0d0d0b | attention (as a fill with ink text)                                                             |
| Danger         | `danger` / `danger-ink`            | #c4122f / #ffffff | late, error, destructive                                                                        |
| Focus          | `focus` / `focus-inverse`          | #0d0d0b / #ffd000 | 3 px focus outline; inverse on ink (`.surface-inverse` swaps it)                                |

**Order states** (`state-<id>` fill + `state-<id>-ink` text, always with an ink border and an icon):

| State                | id            | Fill                            | Text  | Icon      |
| -------------------- | ------------- | ------------------------------- | ----- | --------- |
| Recibido             | `recibido`    | white                           | ink   | clipboard |
| Diagnóstico          | `diagnostico` | floor                           | ink   | search    |
| Esperando aprobación | `aprobacion`  | yellow                          | ink   | hourglass |
| En reparación        | `reparacion`  | white plate over hazard stripes | ink   | wrench    |
| Listo                | `listo`       | green                           | white | check     |
| Entregado            | `entregado`   | ink                             | paper | key       |

shadcn variables (`--background`, `--foreground`, `--primary`, `--accent`, `--muted`, `--border`, `--input`, `--ring`, `--destructive`…) are defined in `:root` as aliases of these tokens, so future `shadcn add` output lands on-brand. `--primary` and `--accent` are both safety yellow with ink text; `--input` is ink (field borders); `--border` is the subtle divider.

### Contrast (WCAG 2.x, computed by `src/lib/contrast.ts`)

Normal text needs 4.5:1, large text (≥ 24 px, or ≥ 18.66 px bold) and UI parts/focus rings 3:1.

| Foreground              | Background              | Ratio   | AA min |
| ----------------------- | ----------------------- | ------- | ------ |
| `ink`                   | `surface`               | 17.66:1 | 4.5:1  |
| `ink`                   | `surface-raised`        | 19.45:1 | 4.5:1  |
| `ink`                   | `surface-sunken`        | 15.41:1 | 4.5:1  |
| `ink`                   | `surface-chat`          | 15.62:1 | 4.5:1  |
| `ink`                   | `surface-chat-out`      | 16.23:1 | 4.5:1  |
| `ink-muted`             | `surface`               | 8.73:1  | 4.5:1  |
| `ink-muted`             | `surface-raised`        | 9.62:1  | 4.5:1  |
| `ink-muted`             | `surface-sunken`        | 7.62:1  | 4.5:1  |
| `ink-muted`             | `surface-chat`          | 7.72:1  | 4.5:1  |
| `ink-muted`             | `accent`                | 6.54:1  | 4.5:1  |
| `accent-ink`            | `accent`                | 13.22:1 | 4.5:1  |
| `ink-inverse`           | `surface-inverse`       | 17.66:1 | 4.5:1  |
| `ink-inverse-muted`     | `surface-inverse`       | 9.67:1  | 4.5:1  |
| `accent`                | `surface-inverse`       | 13.22:1 | 4.5:1  |
| `accent`                | `surface-inverse-hover` | 9.37:1  | 4.5:1  |
| `ink-receipt`           | `surface-chat-out`      | 5.25:1  | 3:1    |
| `success`               | `surface-raised`        | 5.44:1  | 4.5:1  |
| `success`               | `surface`               | 4.94:1  | 4.5:1  |
| `success-ink`           | `success`               | 5.44:1  | 4.5:1  |
| `danger`                | `surface-raised`        | 6.04:1  | 4.5:1  |
| `danger`                | `surface`               | 5.49:1  | 4.5:1  |
| `danger-ink`            | `danger`                | 6.04:1  | 4.5:1  |
| `warning-ink`           | `warning`               | 13.22:1 | 4.5:1  |
| `focus`                 | `surface`               | 17.66:1 | 3:1    |
| `focus`                 | `surface-raised`        | 19.45:1 | 3:1    |
| `focus`                 | `accent`                | 13.22:1 | 3:1    |
| `focus-inverse`         | `surface-inverse`       | 13.22:1 | 3:1    |
| `border-strong`         | `surface`               | 17.66:1 | 3:1    |
| `border-strong`         | `accent`                | 13.22:1 | 3:1    |
| `state-recibido-ink`    | `state-recibido`        | 19.45:1 | 4.5:1  |
| `state-diagnostico-ink` | `state-diagnostico`     | 15.41:1 | 4.5:1  |
| `state-aprobacion-ink`  | `state-aprobacion`      | 13.22:1 | 4.5:1  |
| `state-reparacion-ink`  | `state-reparacion`      | 19.45:1 | 4.5:1  |
| `state-listo-ink`       | `state-listo`           | 5.44:1  | 4.5:1  |
| `state-entregado-ink`   | `state-entregado`       | 17.66:1 | 4.5:1  |

Known failures, by design: `accent` on any light surface (1.2–1.5:1) and `border-subtle` (1.7:1) are never used for text or as a control's only boundary. The landing's floor word (`.landing .word`, yellow over the floor, about 1.2:1) is decorative and `aria-hidden`; the chapter title is also in the card.

### Type

- `--font-display`: **Anybody** (variable, `wdth` 50–150). Headlines, plates, figures. Width is an expressive axis: wide for the hero, condensed (70–85 %) for plates and numbers.
- `--font-sans`: **Barlow** 400–700. Everything else. Drawn from highway signage; good at small sizes outdoors.
- Both load once in `src/app/layout.tsx` with `next/font` (`adjustFontFallback` → metric-matched "Anybody/Barlow Fallback"; system stacks after it in the tokens) so layout shift stays near zero.

Marketing steps (fluid): `text-display-1` (hero, up to 216 px), `text-display-2` (sections), `text-display-3` (cards), `text-display-4`, `text-lead`, `text-sub`. Pair display steps with `display-tight` (900, `wdth` 82 %).

App steps (fixed, never under 13 px), derived from the board, intake phone and quote card in C:

| Utility           | Size / line height | Use                                          |
| ----------------- | ------------------ | -------------------------------------------- |
| `text-app-hero`   | 32 / 0.95          | a single key figure (total, status flip)     |
| `text-app-figure` | 24 / 1             | totals, big numbers                          |
| `text-app-title`  | 20 / 1.05          | screen and card titles (display face)        |
| `text-app-field`  | 17 / 1.3           | input values, buttons (≥ 16 px, no iOS zoom) |
| `text-app-body`   | 16 / 1.4           | default text                                 |
| `text-app-label`  | 14 / 1.25          | field labels, chips                          |
| `text-app-meta`   | 13 / 1.25          | timestamps, captions                         |

`numeric` utility = tabular figures; `display-plate` = condensed plate lettering.

### Space, radii, borders, elevation, layers

- Spacing: Tailwind's 4 px scale plus `gut` (page gutter, fluid 16–48 px), `section` (64–128 px), `tap` 44 px and `tap-lg` 52 px (minimum targets), and the app rhythm `app-xs/sm/md/lg/xl/2xl` = 4/8/12/16/24/32 px. `max-w-page` = 1440 px.
- Radii: `chip` 3 px, `control` 4 px, `panel` 8 px, `bezel` 16 px, `screen` 30 px, `device` 38 px. Nothing is pill-shaped except avatars.
- Borders (`--border-*`): hair 1 px (dividers), control 2 px, panel 3 px, rule 4 px (section rules).
- Elevation: flat. `shadow-hairline` (chat bubble), `shadow-lifted` (floating note, popover, toast), `shadow-device` (phone). Cards get borders, not shadows.
- z-index (`z-*`): base 0, raised 1 (in-flow content over a decorative image), label 3, overlay 6, card 7, board 10, skip 11, sticky 40, popover 50, toast 60.

## Motion

What exists, and the rules for anything new:

- **One easing family.** CSS uses `ease-standard` = `cubic-bezier(0.65, 0, 0.35, 1)` (cubic in-out). JS uses the same curve (`easeInOut` in `src/features/brake-story/timeline.ts`) and smoothstep (`k²(3−2k)`) inside CSS `calc()`.
- **Durations:** `--duration-instant` 100 ms, `fast` 160 ms (hover, press), `base` 240 ms (bars sliding in/out), `slow` 400 ms (larger reveals). Nothing longer for UI.
- **Scroll-scrubbed and reversible.** The story, the board track, the hero type and the kanban are driven by scroll progress, not time. A scroll tracker (`track` in `src/features/brake-story/scroll.ts`) and Lenis write progress into CSS variables (`--story-p`, `--card-t`, `--h1`, `--s`, `--d`, `--pos`); CSS derives every opacity, `font-stretch` and transform from them with `clamp()`. Scrolling up plays everything backwards exactly.
- **No frame loop while still.** Progress updates on scroll events, never in a loop; Lenis's frames run only while it glides (a wheel or an in-page link), then stop. Only the live 3D asks for frames while still, for its idle drift, and only while it is on screen (an `IntersectionObserver` stops it). `tests/e2e/idle-frames.spec.ts` checks every other loop; it runs the 3D in its test mode, which draws on demand, so the drift's own loop was measured on a production build instead (F1-I: 60 frames a second with the 3D on screen, none off it). Battery matters most on phones, where nothing runs at all while the page is still.
- **Critically damped springs** for the 3D: parts and camera use `maath` `damp3/dampQ` (smooth time 0.16 s, camera ×1.2), glow uses exponential damping; no overshoot, no bounce.
- **Stagger by progress, not by delay:** items start at `base + i × step` of progress (0.05–0.08 for photo slots and shots, 0.02–0.03 for quote lines), each ramping over about 1/12 of the scroll.
- **Reduced motion:** with `prefers-reduced-motion: reduce` the 3D story renders a static list of stills and cards in their final state, the mobile bar stops sliding, global CSS clamps transitions/animations to 1 ms, and `/design` samples stay still. Weak GPUs get the same stills.

## Confirmations and feedback

- **Every sensitive action** (removing someone, leaving, handing over, revoking, changing a role, deleting anything) goes through `ConfirmDialog` (`src/components/ui/confirm-dialog.tsx`): a sheet from the bottom on phones, a centred dialog on wider screens, a backdrop, focus trapped and returned, Esc and the backdrop close it. Confirming waits for the server (`onConfirm` returns the action's `ActionResult`): the button keeps its colour with a spinner (still under reduced motion) and says "Un momento…", and Cancel, Esc and the backdrop do nothing until the answer; a success closes it with its toast; a refusal is a toast over the open dialog, which stays for another try. When the row it was about changed meanwhile (another tab or person: an invitation revoked, accepted or expired, a member removed or given another role), the server refuses (`RowChangedError`, never a success over a change already made), the dialog closes, the page renders again as the row is now, and an info toast says what actually happened ("Esa invitación ya estaba revocada…", "Ana ahora es Administradora…"). Actions on a member send the role the page showed, so a role changed meanwhile is said, never overwritten; a hand-over still applies when only its person's role changed, since its dialog never shows that role and what it promises holds. A dialog outside a row, like the hand-over, never moves on to someone else; when its opener is gone, focus goes to the section's heading. The destructive variant is distinct in border, label and button; its label (`eyebrow`) says what happens in a few words ("Pierde permisos", "Sale del taller", "El enlace deja de servir", "Cambia quién manda"), never a warning that is not true. Never an ad-hoc inline box.
- **Every action gives feedback**, by the messages rule below: what happened, in one short Spanish sentence. Errors carry the message from `src/server/modules/shops/messages.ts`, never a raw error.
- **No toast covers a primary action, at any width.** Toasts come in at the top, just under the sticky ink header where a shell has one (the app's and Administración's, marked `top-bar`) and at the very top elsewhere, never at the bottom: on phones the bottom is where forms, sheets and the bar keep their actions, and a toast there took the tap meant for "Enviar invitación" at 375 × 667. A long one (an email address on a phone) reaches a little below the header for its few seconds, over the top of the page. `tests/auth-e2e/sheets.spec.ts` (375 × 667, 390 × 844) and `team-dialog.spec.ts` (1440 × 900) check the toast and the button never meet.
- **Lists change without a jump:** a removed row collapses and fades with `--duration-base` before the server's answer replaces the list; nothing moves otherwise.
- **Motion** uses only the tokens (`--duration-*`, `--ease-standard`, the `--animate-*` entries) and is instant under reduced motion. The dialog is centred by layout, never by a transform, so an animation can never move it.
- **The opener focuses itself** before opening a dialog (`e.currentTarget.focus()`): Safari does not focus a button on tap, and the dialog gives focus back to the element that was active when it opened.
- **No drag handle on the sheet** until a maintained library handles drag-to-close on iOS (shadcn's Drawer sits on vaul, which declares itself unmaintained); a handle that does not drag is worse than none.

## Messages

Guillermo's rule (F1-H2): where each message goes, by what it is.

- **A field's problem stays at the field.** A missing or invalid value shows under its field (`text-danger`, `aria-invalid`, `aria-describedby`), never as a toast: whether the browser caught it or the server refused that one field ("Toño Ibáñez ya es parte del taller."). A refusal that names a field the person cannot see (a hidden `shopId`) is a toast. `refusalToast(state, fields)` in `src/lib/answer.ts` decides.
- **Every other answer to something the person asked for is a toast** (`src/components/ui/toast.tsx`): success and failure; an expired or used code, a new code sent; rate limits and "busy"; a changed role or membership; the new version; no connection. Its variant follows the answer: `success`, `info`, `warning` or `error`, each with its icon (Lucide `CircleCheck`, `Info`, `TriangleAlert`, `CircleAlert`) and colour. A refusal's variant is its `tone` (`ActionResult`, set by `Refusal` or `toneOf`): error unless it says warning or info.
- **Closing.** Success and info close on their own after 5 s, held while hovered or focused. Error and warning stay until the person closes them or a later answer replaces them (each form's answers share an id: «Otro código» replaces «Ese código ya se usó» with «Le mandamos otro código.»). A later answer that is only a field's problem takes the form's earlier toast away (`ToastGone`): the field speaks alone.
- **One toast per answer.** The same id (by default, the same text) replaces, never stacks.
- **Place.** The top, under the shell's sticky header (`--toast-top` in `globals.css`, set by `.top-bar`; `0.5rem` from the top where there is none), the same spot at every width: on phones the keyboard never covers it, the black bar stays readable, and no toast covers a primary action (below).
- **Roles.** `role="status"` for success and info, `role="alert"` for error and warning; a toast never takes focus, not even from the pointer. Its text lands a frame after its box, so screen readers announce it.
- **Over a dialog.** A toast shows above it (`z-toast`), can be closed and is announced: the region carries `aria-live` (Radix's `aria-hidden` skips live regions), `ConfirmDialog` leaves it out of its `inert`, and a press on a toast is never a press outside the dialog.
- **Close button.** 44 × 44 px. Reduced motion is respected; a toast's 5 s is a timer, not motion, and keeps its time.
- **Without scripts.** The server renders the same toast in the same place (`AnswerToast`): CSS closes success and info after 5 s (held on hover and focus), and a checkbox closes it. When the scripts arrive, a toast the person already closed, or that already timed out, stays gone. An answer after a 303 travels in the address as a code, `?aviso=<code>` (`src/lib/flash.ts`), or the page's own marker (`?reenviado=1`, `?codigo=usado`, `?creado=<id>`, `?enviado=1` beside the sender's cookie); never its words, so a link cannot put its own text in a toast. On the prerendered landing a field's problem travels the same way (`?campos=whatsapp.fijo`) and shows at its field; the fields come back empty, and a warning toast says to type them again (`docs/forms.md`).
- **No connection.** An action that never reached the server is an error toast ("No hay conexión. Revise su internet e intente de nuevo."), and the form keeps what was typed.
- **Copy.** Usted; what happened and what to do next; it names only buttons that are enabled at that moment.
- **A page's own state is part of the page,** in the shared inline `Notice` (`src/components/ui/notice.tsx`, tones info, success, warning, danger): an expired invitation link, an empty list, "no access", and the notices that replaced the in-page redirects (`Detour`).

All variants are on `/design` ("Avisos").

## Two surfaces, same tokens

**Marketing** (`(marketing)` layout, `.landing` scope, `src/features/landing/landing.css`): C as it is. Bold display type, fluid steps, hazard tape, the floor, scroll stories. Class names inside the scope are plain (no prefix); buttons, plates, fields and money in the landing's device frames come from `src/components/ui` and `src/components/domain`, never from landing-only copies.

**App** (`.surface-app` scope): light paper, dense, one-handed, legible in sunlight.

- Base text `text-app-body`, tabular figures on by default, every `button/a/input/select/textarea` at least 44 px tall.
- Primary action bottom-reachable, full width on phones, `tap-lg` tall (C's "Guardar y avisar" button).
- Cards: white, 2–3 px ink border, `rounded-control`/`rounded-panel`, padding `app-md`/`app-lg`. Lists: rows separated by `border-subtle` hairlines, `min-h-tap`.
- Labels above fields, `text-app-label` semibold; values `text-app-field` bold when read-only.
- No fluid type in the app; no hero-scale display type except `text-app-hero` for one figure per screen.
- Sign-in and first run (`AuthFrame` + `board/KeyBoard.tsx`): the shop's key board, one scene for the whole journey. A pegboard (dot texture, a lamp's light) with numbered hooks; car keys hang on rings with tags (Ñ plate from `src/lib/sample.ts`, car, status chip). Per step: `/entrar` the day's keys at opening time (one tag flips Diagnóstico → Listo); code: a tag stamped digit by digit; name: a blank staff tag filling in; `/registro`'s Su taller: the new shop's sign painted live over empty hooks; an invitation: the inviting shop's sign, still, with the role offered; `/elegir-taller`: one key per shop, and the keys are the buttons, each with the shop's whole name. Phones get a lower band: a smaller wordmark, no sign over the board, 2–3 keys; there the chooser lists the shops as whole-name buttons on the tag instead of keys. Keys sway once on arrival and on hover; reduced motion leaves the board still. The form hangs on a white tag below, its title with no label above it. The only place the wordmark goes large inside the app.
- Plates: every plate on screen comes from `src/lib/sample.ts` and carries Ñ; `tests/unit/plates.test.ts` fails on a plate-shaped string without Ñ anywhere else in `src/`.
- Shell (`/app` layout): a sticky ink header (wordmark, shop name or the shop switcher when there are several, the person's yellow initials button with name, role and "Cerrar sesión"), a 6 px hazard edge, a left rail on wide screens. Sections appear in the nav only once they exist; the phone bar at the thumb appears with the second section.
- Titles stand alone: no uppercase label above a page's title that repeats it or the header; where something adds information, it goes beside the title (the date on the home board). Inner pages start with their way back (`BackLink`: «‹ Inicio», «‹ Ajustes», «‹ Equipo»).
- Pages outside the shell (404, the error screens) carry the product's ink strip with the wordmark and the hazard tape (`StrayFrame`); the 404 offers «Ir al inicio» and «Entrar a su taller», an error «Intentar de nuevo» and «Ir al inicio». `global-error` has no stylesheet: it draws with the token mirror (`src/lib/tokens.ts`) and the same fonts (`src/lib/fonts.ts`).
- Codes are typed into six plate-style boxes over one real input (autofill and paste work); the box being typed is yellow, and the sixth digit sends the code. "Otro código" counts down a minute after each send.

## Components

`src/components/ui/` — shadcn (Tailwind v4, radix-ui), restyled to C. `components.json` points future `shadcn add` at the same paths.

| Component                            | When                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                             | `primary` (yellow, ink border): the one main action. `ink` (ink, yellow text): marketing CTAs (every landing CTA). `outline`: secondary. `ghost`: tertiary/inline. `destructive`: irreversible. Sizes `sm` 44, `md` 48, `lg` 56 px, `icon` 44 px.                                                                                                                                  |
| `Input`, `Textarea`                  | Text entry. 2 px ink border, 48 px, `aria-invalid` turns the border red. Pair with `Label` and an error line in `text-danger`.                                                                                                                                                                                                                                                     |
| `Label`                              | Every field.                                                                                                                                                                                                                                                                                                                                                                       |
| `Select`                             | One of a short list (≤ 7). Highlighted option turns yellow like the board window.                                                                                                                                                                                                                                                                                                  |
| `Checkbox`                           | Approving quote lines, multi-select. 24 px box, 44 px hit area, green when checked (C's approval box).                                                                                                                                                                                                                                                                             |
| `Pagination`                         | A list in numbered pages (the history). Plain links, so it works before the scripts; the current page yellow; arrows that grey out at the ends; "…" for pages left out. On phones only the current page between the first and the last: one line of 44 px targets. Above the list, "Mostrando 11–20 de 134" and the rows per page (10, 20, 50) in a native select, in the address. |
| `Toaster` + `toast()`, `AnswerToast` | An answer to something the person asked for, by the messages rule (above). `Toaster` once per surface.                                                                                                                                                                                                                                                                             |
| `Notice`                             | A page's own state: an expired link, an empty list, no access.                                                                                                                                                                                                                                                                                                                     |

`src/components/domain/` — the shop's vocabulary:

| Component        | Props                                                                                                | Notes                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `PlateBadge`     | `plate`, `size` sm/md/lg, `digit`                                                                    | Costa Rican plate. Accepts Ñ. `digit` highlights the last digit (revisión técnica month). |
| `OrderStateChip` | `state` (6 ids), `size`                                                                              | Colour + icon + word. "En reparación" puts a solid label plate over the hazard stripes.   |
| `Money`          | `centimos`, `struck`                                                                                 | Uses `formatColones`.                                                                     |
| `QuoteLine`      | `label`, `centimos`, `urgency` urgente/pronto/puede-esperar, `decision` pendiente/aprobado/rechazado | Use inside a `<ul>`.                                                                      |
| `BoardCard`      | `plate`, `vehicle`, `state`, `time`, `late`, `mine`                                                  | Late cards go red; the customer's own order is yellow.                                    |

Icons: **Lucide** (`lucide-react`) only, `strokeWidth` 2.5 at 16–20 px, `aria-hidden` when next to text. No emoji as icons.

### Money

`src/lib/money.ts`. Money is stored as **integer céntimos**.

- `formatColones(centimos)`: `₡104.412` — colón sign, no space, dot thousands, no decimals when whole; non-zero céntimos show as `,50` (`₡104.412,50`). Negatives use a true minus before the sign: `−₡1.500`. Non-integers, NaN and Infinity throw `TypeError`.
- `formatColonesRounded(centimos)`: rounds half away from zero to whole colones first (cash, summaries).
- `toCentimos(colones)`, `formatWholeColones(colones)`: for data kept in whole colones (plans, sample data).

## Accessibility rules

- Every text pair from the table above; new pairs get added to `CONTRAST_PAIRS` in `src/lib/contrast.ts` (the test checks them).
- Focus: 3 px solid `focus` outline, 2–3 px offset, on every interactive element; `focus-inverse` on ink.
- Targets ≥ 44 × 44 px (`min-h-tap`, `size-tap`); checkbox hit areas extend with an inset pseudo-element.
- **Nothing that receives taps ever moves.** A tappable element is a static box (never transformed or animated) that covers everything it shows; what moves inside it is decorative and has `pointer-events: none` (the chooser keys swing inside a still button).
- **Hover only for real pointers.** Every hover effect sits under `@media (hover: hover) and (pointer: fine)`: Tailwind's `hover:` does this; custom CSS must wrap its `:hover` (`tests/unit/hover.test.ts` fails otherwise). iOS applies `:hover` on a tap, and a tap whose hover moves or changes things can lose its click. Touch gets instant pressed feedback instead (`active:` colour or shadow, never movement).
- State never by colour alone: chips carry icon and word; late cards say "Atrasado".
- Inputs: visible label, `aria-invalid` + `aria-describedby` error text, `inputMode` for numbers.
- `lang="es-CR"`, usted, plain words. Decorative layers `aria-hidden`.
- Respect `prefers-reduced-motion` (see Motion).

## Anti-slop list

Never: purple or blue gradients · glassmorphism or backdrop blur · cards with a coloured left-border accent · pill badges everywhere · the default centred hero with a gradient blob · a three-column icon feature grid · default font pairs (Inter + anything) · fake testimonials, logos or invented stats · marketing filler ("revolucione su taller") · emoji as icons · drop shadows on flat cards · rounded-2xl everything.

## Adding a component

1. Check `/design`; extend an existing component before adding one.
2. shadcn primitive: `pnpm dlx shadcn@latest add <name>`, then restyle: ink borders, `rounded-control`, tokens only, `min-h-tap`, `focus-visible:outline-3 outline-focus`.
3. Domain component: `src/components/domain/<name>.tsx`, server component unless it needs state, props in the shop's language, Spanish (usted) copy.
4. Add it with every state (default, hover, focus, disabled, invalid, checked…) to `src/app/design/Guide.tsx`.
5. Run `pnpm test` (tokens and contrast), `pnpm lint`, `pnpm typecheck`; check `/design` at 1440 and 390 px; update the visual baseline (Linux, Docker).
