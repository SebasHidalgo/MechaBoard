# MechaBoard design system

Direction E · «¿Ya está?». The customer's question piles up on a vermilion street poster; the shop's answer lands heavy and sweeps it away. Outside, on the landing, the vermilion can fill the screen. Inside the app it is an accent on calm bone paper, because people use the app all day.

Living guide: `/design` (dev route, needs `ENABLE_DEV_ROUTES=1`), every token and every component in its states. Tokens: `src/app/globals.css`. TS mirror for what draws without the stylesheet (`global-error`, the emails): `src/lib/tokens.ts`.

Icons and share image: `pnpm brand:images` (`tools/brand/images.mjs`) draws the mark (the answer's vermilion bubble with an ink M) from `src/lib/tokens.ts` into `src/app/icon.svg`, `favicon.ico` (16, 32, 48), `apple-icon.png` (on bone), `public/icons/` (192, 512, maskable) and the landing's `opengraph-image.png`. Run it after changing the mark, a colour, the fonts or the tagline, and update `opengraph-image.alt.txt` if the picture changes. The browser bar is paper in the app and vermilion on the landing (`viewport.themeColor`). The landing's tab title is the product's name alone; every other page's is its section first, short, then the name («Equipo · MechaBoard»: the root layout's template, each page's `title`; the error screens set «Error · MechaBoard» with React's `<title>`). Because the titles differ, Next's own route announcer reads out each move inside the app.

## Principles

1. **The answer is the product.** «Ya está.» is the one loud thing: it is heavy, vermilion and lands. Everything else stays quiet so it can be heard.
2. **Calm inside, poster outside.** The app is bone paper and ink; the vermilion marks the one main action and what is current. The landing is the poster.
3. **Ink on paper, readable in the sun.** Near-black ink on warm bone, contrast above AA everywhere; a state is always icon plus word, never colour alone.
4. **Heavy and honest.** 2 px ink borders, generous radii, pills for actions and states, an ink offset shadow for things that can be pressed or picked up. No blur, no glass, no gradients.
5. **Numbers are the product too.** Plates, colones and codes use the mono face with even figures and never wrap.
6. **Things fall and land.** Motion is a drop with a small settle, never a glide or a glow; it explains a change and then stops.

## Tokens

All tokens live in one `@theme static` block in `src/app/globals.css` and generate Tailwind utilities (`bg-surface`, `text-ink-muted`, `border-border-strong`, `z-sticky`, `ease-standard`, `rounded-panel`, `text-app-body`, `p-app-md`, `min-h-tap`…). In plain CSS use `var(--color-…)`.

`tests/unit/tokens.test.ts` fails if any `.css/.ts/.tsx` under `src/` (outside the token file and its TS mirror) contains a raw hex colour (including Tailwind arbitrary `bg-[#fff]`), an `rgb()/hsl()/oklch()…` literal, or a numeric z-index (`z-index: 3`, `zIndex: 3`, `z-10`, `z-[5]`). It also checks `src/lib/tokens.ts` against the CSS and every contrast pair.

### Colour roles

| Role         | Tokens                                                                                                 | Use                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surfaces     | `surface` (bone), `surface-paper`, `surface-raised` (white), `surface-sunken`, `surface-inverse` (ink) | Bone is the app's page; paper for bars, menus and sheets; white for cards and fields; sunken for pressed and selected rows; ink for the `ink` button and the avatar. |
| Ink          | `ink`, `ink-muted`, `ink-inverse`, `ink-inverse-muted`                                                 | Text. Muted for secondary lines, never for a field's value.                                                                                                          |
| Accent       | `accent` (vermilion #FF4A1C), `accent-hover`, `accent-press`, `accent-ink`                             | Always with ink text and an ink border. See "Where the vermilion goes".                                                                                              |
| Answers      | `success`/`-soft`, `warning`/`-soft`, `danger`/`-soft` (crimson), each with its `-ink`                 | Toasts, notices, field errors and badges: soft fill, strong border and text, icon and word.                                                                          |
| Borders      | `border-strong` (ink), `border-field` (≥ 3:1 on white), `border-subtle`, `border-inverse`              | Frames, fields, dividers, lines on ink.                                                                                                                              |
| Focus        | `focus` (ink), `focus-inverse` (vermilion, on ink)                                                     | The 3 px focus ring.                                                                                                                                                 |
| Order states | `state-<id>` and `state-<id>-ink`                                                                      | `OrderStateChip`. Listo is the vermilion one.                                                                                                                        |

### Where the vermilion goes

In the app, the vermilion is an accent:

- **Yes:** the one primary button of a screen; the «Ya está» badge and the Listo state; the mark of what is current (the active tab's underline, the active nav item's pill); the bar under the code box being typed; a plate's last digit when the month matters; the offset shadow of the person's own order card.
- **No:** large backgrounds inside the app; errors (they are crimson, with an icon and the word «Error»); text on bone or white (it does not reach 4.5:1); two vermilion actions on one screen.

On the landing it is the poster ground: the hero's first two acts, the Costa Rica section, the middle price tag, the final «Ya está.».

### Contrast

Every text and border pair is in `CONTRAST_PAIRS` (`src/lib/contrast.ts`) with its minimum (4.5 text, 3 large text and borders); `tests/unit/tokens.test.ts` computes each from the tokens, and `/design` ("Color") shows them live. A new pair goes in that list first.

### Type

- `--font-display`: **Big Shoulders** (variable, `opsz` 10–72, `wght` 100–900). Headlines, buttons, big figures, the wordmark. Tall and condensed, a poster face; 800 for titles and buttons, 900 for the wordmark and «Ya está.».
- `--font-sans`: **Atkinson Hyperlegible Next** (`wght` 200–800). Everything else: letters that never read as each other.
- `--font-mono`: **Atkinson Hyperlegible Mono** (`wght` 200–800). Plates, colones, codes (`plate-text`: 700, tracking 0.06 em, tabular figures, slashed zero). Not preloaded.
- **Self-hosted** (`src/lib/fonts/`, latin subsets, OFL in `LICENSES.md`) through `next/font/local` with `adjustFontFallback: "Arial"`: Next measures each file and writes a metric-matched fallback, so the swap does not move the layout. Google's metrics list knows none of the three, so `next/font/google` printed "Failed to find font override values" and swapped them unmatched: the landing headline jumped when the fonts arrived (E1). Total: about 110 KB, two preloaded.
- No other font is loaded.

Marketing steps (fluid): `text-display-1` (hero), `text-display-2` (sections), `text-display-3` (cards), `text-lead`.

App steps (fixed, never under 13 px):

| Utility            | Size / line height | Use                                            |
| ------------------ | ------------------ | ---------------------------------------------- |
| `text-app-hero`    | 44 / 1.02          | the sign-in screens' title, one figure         |
| `text-app-figure`  | 32 / 1             | totals, big numbers (display face)             |
| `text-app-title`   | 26 / 1.08          | screen and card titles (display face)          |
| `text-app-heading` | 20 / 1.1           | sub-headings and names in lists (display face) |
| `text-app-field`   | 17 / 1.35          | input values (≥ 16 px, no iOS zoom)            |
| `text-app-body`    | 16 / 1.5           | default text                                   |
| `text-app-label`   | 15 / 1.3           | field labels, badges                           |
| `text-app-meta`    | 13 / 1.35          | timestamps, captions; the minimum              |

`numeric` = tabular figures.

### Space, radii, borders, elevation, layers

- Spacing: Tailwind's 4 px scale plus `gut` (page gutter, fluid 20–40 px), `section` (80–144 px), `tap` 44 px and `tap-lg` 56 px, and the app rhythm `app-xs/sm/md/lg/xl/2xl` = 4/8/12/16/24/32 px. `max-w-page` = 1280 px.
- Radii: `plate` 8 px, `control` 14 px (fields), `panel` 20 px (cards, dialogs, menus), `pill` (buttons, badges, nav marks, avatars).
- Borders: 1 px dividers, 1.5 px badges, 2 px controls and panels.
- Elevation: `shadow-offset` / `shadow-offset-lg` (an ink offset, for cards that stand on the page: plans, the board), `shadow-lifted` (what floats: menus, toasts). The primary button carries a 3 px ink offset that closes to 1 px when pressed.
- z-index (`z-*`): base 0, raised 1, label 3, overlay 6, card 7, board 10, skip 11, sticky 40, popover 50, toast 60, loader 70.

## Motion

- **Two curves.** `ease-standard` = `cubic-bezier(0.16, 1, 0.3, 1)` for what enters (fast out, soft landing); `ease-in` for what leaves.
- **Durations:** `instant` 100 ms, `fast` 160 ms (hover, press), `base` 240 ms (bars, fades), `slow` 400 ms (reveals), `drop` 460 ms (a toast or bubble dropping in), `land` 620 ms (a section landing).
- **Drops, not glides.** `animate-drop-in` falls a little, overshoots by a few pixels and settles; `drop-seq` staggers a group by `--i` (140 ms). Sections of the landing land the same way as they enter (`Reveal.tsx`); what is already on screen at load stays as painted.
- **No frame loop while still.** The hero's physics runs only while a body moves, then sleeps, and stops off screen; nothing else asks for frames. `tests/e2e/idle-frames.spec.ts` checks the pile, the answer, the board and the page below.
- **Reduced motion:** global CSS clamps transitions and animations to 1 ms; the hero is a still poster that tells its three acts; the landing's sections do not wait to appear; the loader does not run; `/design` samples stay still.

### Landing

- **The hero in three acts** (`src/features/landing/Hero.tsx`, on a sticky 280 svh track): the customers' questions and missed calls fall and pile up (a small XPBD solver, `physics.ts`); past 15 % of the track a heavy «Ya está.» falls through the copy's shelf, hits the pile or the floor and sweeps everything off while bone grows from the impact; past 45 % the shop's board rises under the headline, and the customer's car moves one column into «Listo» and gets its «Ya está». Scrolling back undoes each act.
- **The still poster is the default markup:** without scripts and with reduced motion the hero shows the hand-placed pile with «Ya está.» on top, and the board below with the car already in «Listo». The live class is added only by the script, once the fonts are ready.
- **Every bubble rests in the pile** (E2). On desktop the line and the action are a column with no top face, out to the right edge: its top used to be the stage's top edge, an invisible ledge under the nav where bubbles slept. A sleeping bubble must reach the floor through bubbles that touch; one whose support moved off wakes and falls. `tests/unit/hero-pile.test.ts` plays Hero's own spawn, a drag or a tap and the sweep over many seeds at 390 and 1440 px.
- **The headline's weight is fixed** (800). It used to follow the pile's height, counted only from bodies asleep, so it stepped seconds after the pile looked still (E1).
- Bubbles and the board's columns are `aria-hidden`; the board has a caption that says it is sample data.

### Loader

`src/features/landing/loader.ts`: «La persiana», on every environment, production included. The shop's metal shutter, its «Abierto» sign swinging on its wire, rises and shows the page. An inline script builds it before the hero paints, outside React (on the `<html>` element, so hydration never sees it); it lasts until the fonts are ready and the sign has settled (1 s), starts rising by 1.2 s and is gone by 1.5 s (a CSS animation caps it too), never traps focus (`aria-hidden`, `pointer-events: none`), shows on every full load and reload of `/` and remembers nothing (E3; React never runs the inline script again after a move inside the site, so a link back to `/` gets none, and no other page has it), and never runs without scripts or with reduced motion. Automated browsers get none; `tests/e2e/loader.spec.ts` stands in for a person.

## Confirmations and feedback

- **Every sensitive action** (removing someone, leaving, handing over, revoking, changing a role, deleting anything) goes through `ConfirmDialog` (`src/components/ui/confirm-dialog.tsx`): a sheet from the bottom on phones, a centred dialog on wider screens, a backdrop, focus trapped and returned, Esc and the backdrop close it. Confirming waits for the server (`onConfirm` returns the action's `ActionResult`): the button keeps its colour with a spinner (still under reduced motion) and says "Un momento…", and Cancel, Esc and the backdrop do nothing until the answer; a success closes it with its toast; a refusal is a toast over the open dialog, which stays for another try. When the row it was about changed meanwhile (another tab or person: an invitation revoked, accepted or expired, a member removed or given another role), the server refuses (`RowChangedError`, or a `Refusal` with `rowChanged` as Seguridad's app removal does; never a success over a change already made), the dialog closes, the page renders again as the row is now, and an info toast says what actually happened ("Esa invitación ya estaba revocada…", "Ana ahora es Administradora…"). Actions on a member send the role the page showed, so a role changed meanwhile is said, never overwritten; a hand-over still applies when only its person's role changed, since its dialog never shows that role and what it promises holds. A dialog outside a row, like the hand-over, never moves on to someone else; when its opener is gone, focus goes to the section's heading. The destructive variant is distinct in border, label and button; its label (`eyebrow`) says what happens in a few words ("Pierde permisos", "Sale del taller", "El enlace deja de servir", "Cambia quién manda"), never a warning that is not true. Never an ad-hoc inline box.
- **Every action gives feedback**, by the messages rule below: what happened, in one short Spanish sentence. Errors carry the message from `src/server/modules/shops/messages.ts`, never a raw error.
- **No toast covers a primary action, at any width.** Toasts come in at the top, just under the sticky ink header where a shell has one (the app's and Administración's, marked `top-bar`) and at the very top elsewhere, never at the bottom: on phones the bottom is where forms, sheets and the bar keep their actions, and a toast there took the tap meant for "Enviar invitación" at 375 × 667. A long one (an email address on a phone) reaches a little below the header for its few seconds, over the top of the page. `tests/auth-e2e/sheets.spec.ts` (375 × 667, 390 × 844) and `team-dialog.spec.ts` (1440 × 900) check the toast and the button never meet.
- **Lists change without a jump:** a removed row collapses and fades with `--duration-base` before the server's answer replaces the list; nothing moves otherwise.
- **Motion** uses only the tokens (`--duration-*`, `--ease-standard`, the `--animate-*` entries) and is instant under reduced motion. The dialog is centred by layout, never by a transform, so an animation can never move it.
- **The opener focuses itself** before opening a dialog (`e.currentTarget.focus()`): Safari does not focus a button on tap, and the dialog gives focus back to the element that was active when it opened.
- **No drag handle on the sheet** until a maintained library handles drag-to-close on iOS (shadcn's Drawer sits on vaul, which declares itself unmaintained); a handle that does not drag is worse than none.

## Messages

Guillermo's rule (F1-H2): where each message goes, by what it is.

- **A field's problem stays at the field.** A missing or invalid value shows under its field (`text-danger`, `aria-invalid`, `aria-describedby`), never as a toast: whether the browser caught it or the server refused that one field ("Toño Ibáñez ya es parte del taller."). A refusal that names a field the person cannot see (a hidden `shopId`) is a toast. `refusalToast(state, fields)` in `src/lib/answer.ts` decides.
- **Every other answer to something the person asked for is a toast** (`src/components/ui/toast.tsx`): success and failure; an expired or used code, a new code sent; rate limits and "busy"; a changed role or membership; the new version; no connection. Its variant follows the answer: `success`, `info`, `warning` or `error`, each with its Phosphor icon (`CheckCircle`, `Info`, `Warning`, `WarningOctagon`) and colour. A refusal's variant is its `tone` (`ActionResult`, set by `Refusal` or `toneOf`): error unless it says warning or info.
- **Closing.** Success and info close on their own after 5 s, held while hovered or focused. Error and warning stay until the person closes them or a later answer replaces them (each form's answers share an id: «Otro código» replaces «Ese código ya se usó» with «Le mandamos otro código.»). A later answer that is only a field's problem takes the form's earlier toast away (`ToastGone`): the field speaks alone.
- **One toast per answer.** The same id (by default, the same text) replaces, never stacks.
- **Once.** A toast belongs to the one answer that produced it: it never comes back through navigation, Back, Forward, a reload or a cached page. With Cache Components, Next hides a page left behind with React's `<Activity>` instead of unmounting it; showing it again keeps its state (the form's last answer included) and runs its effects again. So `AnswerToast` and `ToastGone` act once per answer, remembered in a ref, which survives the hiding (`useOnce` in `toast.tsx`). An answer the address carried leaves it as soon as the scripts run, so neither a reload nor Back finds it: `Flash` drops `?aviso=`, `CreatedToast` `?creado=`, the landing form `?campos=`, and every other `AnswerToast` names its own parameters in `from` (`?codigo=` and `?error=` on `/entrar`, `?codigo=` and `?reenviado=` on `/entrar/codigo`, `?error=` and `?codigo=` on an invitation's page, `?error=` on a shop invitation's page, `?piloto=` and `?enviado=` on the landing). Before the scripts nothing can take it out of the address, and a reload of that page shows its toast again. Equipo's invitation link shows once too: the panel forgets the link when the page is hidden (`InvitePanel`, `tests/auth-e2e/link-once.spec.ts`). `tests/auth-e2e/toast-once.spec.ts` goes away and back from the shop's screens (the welcome, Ajustes, Equipo's link, email and refusal, Mi perfil), Administración's (an app set up, an invitation sent) and the address's answers (sign-in, the code step, an invitation's refusal); `tests/e2e/pilot-form.spec.ts` from the landing form's. The rest share `AnswerToast` and `ToastGone`.
- **Place.** The top, under the shell's sticky header (`--toast-top` in `globals.css`, set by `.top-bar`; `0.5rem` from the top where there is none; on wide sign-in screens `--toast-left` centres them over the form, set by `[data-auth-frame]`). Only the page shown sets them: a page the router keeps hidden sits under an inline `display: none`, which both selectors skip, so Back from Administración to its code page (`/admin/verificar`) leaves no gap of the hidden panel's bar (`tests/auth-e2e/toast-place.spec.ts`). The same spot at every width: on phones the keyboard never covers it, the black bar stays readable, and no toast covers a primary action (below).
- **Roles.** `role="status"` for success and info, `role="alert"` for error and warning; a toast never takes focus, not even from the pointer. Its text lands a frame after its box, so screen readers announce it.
- **Over a dialog.** A toast shows above it (`z-toast`), can be closed and is announced: the region carries `aria-live` (Radix's `aria-hidden` skips live regions), `ConfirmDialog` leaves it out of its `inert`, and a press on a toast is never a press outside the dialog.
- **Close button.** 44 × 44 px. Reduced motion is respected; a toast's 5 s is a timer, not motion, and keeps its time.
- **Without scripts.** The server renders the same toast in the same place (`AnswerToast`): CSS closes success and info after 5 s (held on hover and focus), and a checkbox closes it. When the scripts arrive, a toast the person already closed, or that already timed out, stays gone. An answer after a 303 travels in the address as a code, `?aviso=<code>` (`src/lib/flash.ts`), or the page's own marker (`?reenviado=1`, `?codigo=usado`, `?creado=<id>`, `?enviado=1` beside the sender's cookie); never its words, so a link cannot put its own text in a toast. On the prerendered landing a field's problem travels the same way (`?campos=whatsapp.fijo`) and shows at its field; the fields come back empty, and a warning toast says to type them again (`docs/forms.md`).
- **No connection.** An action that never reached the server is an error toast ("No hay conexión. Revise su internet e intente de nuevo."), and the form keeps what was typed.
- **Copy.** Usted; what happened and what to do next; it names only buttons that are enabled at that moment.
- **A page's own state is part of the page,** in the shared inline `Notice` (`src/components/ui/notice.tsx`, tones info, success, warning, danger): an expired invitation link, an empty list, "no access", and the notices that replaced the in-page redirects (`Detour`).

All variants are on `/design` ("Avisos").

## Two surfaces, same tokens

**Marketing** (`(marketing)` layout, `.landing` scope, `src/features/landing/landing.css`): the poster. Fluid display steps, vermilion grounds, bubbles, the board on sample data. Class names inside the scope are plain (no prefix); buttons, plates, badges and money come from `src/components/ui` and `src/components/domain`, never from landing-only copies. `/privacidad` is a reading page in the same scope, under a vermilion top bar.

**App** (`.surface-app` scope): bone paper, dense, one-handed, legible in sunlight.

- Base text `text-app-body`, tabular figures on by default, every `button/a/input/select/textarea` at least 44 px tall.
- One primary (vermilion) action per screen, full width on phones, `tap-lg` tall; secondary actions in ink, paper or as links.
- Cards: white, 2 px ink border, `rounded-panel`, padding `app-lg`/`app-xl`. Lists: rows separated by `border-subtle` hairlines, `min-h-tap`.
- Labels above fields, `text-app-label` bold; values `text-app-field`.
- No fluid type in the app; display type only for titles, figures and buttons.
- **Sign-in and first run** (`AuthFrame` + `AuthScene`): on wide screens an ink panel on the left (sticky) with the wordmark and a short scene of bubbles for the step, dropping in once: `/entrar` the customers' questions and the shop's «Ya está.»; the code step an email card with six boxes and «Ya casi está.»; the name step «¿Con quién hablo?» and «Con <name>.»; Su taller the new shop's board card, its name typed live; the chooser, the default; an expired or refused link and the no-shop page, the questions without the answer (`aviso`). On the right the form on a white card with a 2 px ink border, its `text-app-hero` title and one line under it. On phones the ink panel is a slim 64 px band with the wordmark, and the shop's name on the screens that open or join one; the scene is not shown. The chooser (`ShopChooser`) lists each shop as a whole-name button.
- Plates: every plate on screen comes from `src/lib/sample.ts` and carries Ñ; `tests/unit/plates.test.ts` fails on a plate-shaped string without Ñ anywhere else in `src/`.
- **Shell** (`/app` layout, E2): one centred column (`max-w-6xl`) under a sticky paper header with a 2 px ink rule (`top-bar`, 64 px at every width, which `--toast-top` counts on, and `--top-bar`, the scroll margin every element with an `id` in the shell's `main` gets under it (not `:root:has`, which a shell the router keeps hidden would still match), so a section link such as `/admin/invitaciones#cerradas` lands just below the bar; `tests/auth-e2e/section-links.spec.ts`). The bar holds the wordmark (from 640 px), the shop's name over the person's role in it (the shop switcher when there are several; a long name ends in "…" in the bar, whole in the switcher, the account menu and Inicio), the sections and the person's ink avatar opening the account menu. From 768 px the sections are pills in the bar, the current one vermilion with an ink border. Below 768 px they are a tab bar at the thumb (`TabBar`): every section always in view and one tap away, reachable one-handed with greasy hands, its icon in a vermilion pill when current; a hamburger would hide two sections behind a second tap. No left rail: the content gets the full width and the same left edge as the bar. Administración (E3, `AdminFrame`) uses the same shell and `SectionNav`: the wordmark, «Administración» over «La plataforma», its four sections (pills from 1024 px, the tab bar below) and the account menu with Seguridad. Its pages share `(panel)/parts.tsx`: a `PageHeader` with its facts (`Facts`) or its one main action, lists as one bordered panel whose rows stack on phones and become columns with a paper head row from 1024 px (`Table`), row actions even across a phone and at the row's end from 640 px, a form or the code step beside an «Así funciona» note (`HowItWorks`, `src/components/ui/how-it-works.tsx`, shared with Clientes), and addresses through `Email`, never `break-all`.
- **Page header** (`PageHeader`, `src/components/ui/page-header.tsx`): every app page starts with it: the way back (`BackLink`) on inner pages, the `text-app-hero` title, one line under it, and the page's own fact or action on the right from 768 px (Inicio's date); a 2 px ink rule closes it. Titles stand alone: no label above a page's title that repeats it.
- **Layouts:** Inicio is the board (its columns with their counts, three across from 768 px, one list on phones, then the empty state with one icon and two lines) and the shop's facts in one even strip. Ajustes is settings rows: the heading and one line on the left from 1024 px, the card on the right; the delicate zone in a crimson card with one row per action. Equipo puts the lists (Personas, Invitaciones pendientes, Historial) on the left and inviting, its one main action, in a card with an ink head that stays beside them from 1024 px; members read as a table there (person, role, «Quitar») and as stacked rows on phones, each with its initials. Historial is the day-by-day list with a bar above it, in the first view (the range, and the page size: 5, 10, 15, 20 or «Todos», 5 by default; «Todos» stops at `HISTORY_CAP` in `src/shared/history.ts` and says so), and the pages under it. Mi perfil is the form in a card with the person's identity card beside it (above it on phones). Clientes is the search (a GET form: «Buscar» before the scripts, results as one types after) over one bordered list that stacks on phones and becomes columns (Cliente, Teléfono, Vehículos) with a paper head row from 1024 px, 20 a page; an empty search offers to add the one searched for. A customer's page puts «Datos» in a card on the left from 1024 px (above on phones; for a mechanic a notice in its place) and Vehículos and Historial on the right, the plate and the car in two even columns. New and edit customer are the form in a card beside «Así funciona», person or company as two segments, a repeated phone or identification refused at its field with «Usar ese cliente» under it. A native select takes `selectClass` and the `Chevron` beside it (`src/components/ui/field.ts`, `chevron.tsx`). Names and addresses wrap (`break-words`, `Email`), never with `break-all`: `Email` (`src/components/ui/email.tsx`) offers its breaks before «@», «.» and «+», and breaks inside a part only when nothing else fits (`wrap-anywhere`). A toast's text and a confirmation's title and description pass through `withEmails`, which puts each address in them in an `Email`; `tests/auth-e2e/long-email.spec.ts` checks them at 360 and 1440 px.
- Pages outside the shell (404, the error screens) carry a paper strip with the wordmark (`StrayFrame`) and one card (`StrayCard`): the mark («404», the error's octagon) on an ink panel, a band on phones, then the title, the words and two even actions. `global-error` has no stylesheet: it draws with the token mirror (`src/lib/tokens.ts`) and the same fonts.
- Codes are typed into six plate-style boxes over one real input (autofill and paste work); the box being typed carries a vermilion bar along its foot, and the sixth digit sends the code. "Otro código" counts down a minute after each send.

## Components

`src/components/ui/` — shadcn (Tailwind v4, radix-ui), restyled to E. `components.json` points future `shadcn add` at the same paths.

| Component                             | When                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                              | Pills in the display face, extrabold. `primary` (vermilion, ink border and offset): the one main action. `ink`: secondary actions and the landing's calls to action. `outline` (paper): tertiary. `ghost`: inline, underlined on hover. `destructive` (crimson). Sizes `sm` 44, `md` 48, `lg` 56 px, `icon` 44 px. States: hover (pointer only), focus ring, pressed (the offset closes), disabled (sunken, muted), loading (`CircleNotch` and "…", `aria-busy`). |
| `Input`, `Textarea`                   | 52 px, 2 px `border-field`, ink on hover and focus; `aria-invalid` turns it crimson on a soft crimson fill. Pair with `Label` and `FieldError`.                                                                                                                                                                                                                                                                                                                   |
| `FieldError`                          | A field's problem: crimson, `WarningOctagon` and a hidden «Error:» before the words, its `id` for `aria-describedby`.                                                                                                                                                                                                                                                                                                                                             |
| `Label`                               | Every field.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `Select`                              | One of a short list (≤ 7). The highlighted option turns sunken.                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Checkbox`                            | 26 px box, 44 px hit area, ink when checked.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `Badge`                               | A small speech bubble with a tail: icon plus word. Tones `answer` (vermilion, «Ya está»), `late` (ink, «Atrasado»), `ok`, `wait`, `error`, `plain`.                                                                                                                                                                                                                                                                                                               |
| `Pagination`                          | A list in numbered pages. Plain links, so it works before the scripts; the current page in ink; on phones only the current page between the first and the last.                                                                                                                                                                                                                                                                                                   |
| `Toaster` + `toast()`, `AnswerToast`  | An answer to something the person asked for, by the messages rule (below). Drops in under the header with its icon and colour.                                                                                                                                                                                                                                                                                                                                    |
| `Notice`                              | A page's own state: an expired link, an empty list, no access.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ConfirmDialog`                       | Every sensitive action (below).                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Wordmark`                            | The product's name in the poster face, black weight; size from the caller.                                                                                                                                                                                                                                                                                                                                                                                        |
| `PageHeader`                          | Every app page's head: the way back, the title, one line, and its fact or action on the right.                                                                                                                                                                                                                                                                                                                                                                    |
| `StrayFrame`, `StrayCard`, `BackLink` | Pages outside the shell; the way back.                                                                                                                                                                                                                                                                                                                                                                                                                            |

Patterns on `/design` without a component of their own yet: tables (white panel, paper header row, hairline rows), tabs (vermilion underline), the account menu (`menuPanel`, `menuRow` in `PersonMenu.tsx`), empty states (dashed panel, one icon, one line, one action), and the board's empty state (one icon, a title, one line).

`src/components/domain/` — the shop's vocabulary:

| Component        | Props                                                                                                | Notes                                                                                                             |
| ---------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `PlateBadge`     | `plate`, `size` sm/md/lg, `digit`                                                                    | Costa Rican plate in the mono face. Accepts Ñ. `digit` puts the last digit on vermilion (revisión técnica month). |
| `OrderStateChip` | `state` (6 ids), `size`                                                                              | A bubble-tailed pill: colour, icon and word.                                                                      |
| `Money`          | `centimos`, `struck`                                                                                 | Uses `formatColones`.                                                                                             |
| `QuoteLine`      | `label`, `centimos`, `urgency` urgente/pronto/puede-esperar, `decision` pendiente/aprobado/rechazado | Use inside a `<ul>`.                                                                                              |
| `BoardCard`      | `plate`, `vehicle`, `state`, `time`, `late`, `mine`                                                  | A late card says «Atrasado» on an ink badge; the person's own order gets a vermilion offset.                      |

Icons: **Phosphor** (`@phosphor-icons/react/dist/ssr`) only, `weight="bold"` (or `fill` for the current nav item and error marks), 16–24 px, `aria-hidden` next to text. No emoji as icons.

### Money

`src/lib/money.ts`. Money is stored as **integer céntimos**.

- `formatColones(centimos)`: `₡104.412` — colón sign, no space, dot thousands, no decimals when whole; non-zero céntimos show as `,50` (`₡104.412,50`). Negatives use a true minus before the sign: `−₡1.500`. Non-integers, NaN and Infinity throw `TypeError`.
- `formatColonesRounded(centimos)`: rounds half away from zero to whole colones first (cash, summaries).
- `toCentimos(colones)`, `formatWholeColones(colones)`: for data kept in whole colones (plans, sample data).

## Accessibility rules

- Every text pair from the table above; new pairs get added to `CONTRAST_PAIRS` in `src/lib/contrast.ts` (the test checks them).
- Focus: 3 px solid `focus` outline, 2–3 px offset, on every interactive element; `focus-inverse` on ink.
- Targets ≥ 44 × 44 px (`min-h-tap`, `size-tap`); checkbox hit areas extend with an inset pseudo-element.
- **Nothing that receives taps ever moves.** A tappable element is a static box (never transformed or animated) that covers everything it shows; what moves inside it is decorative and has `pointer-events: none` (the sign-in scene's bubbles never take a tap).
- **Hover only for real pointers.** Every hover effect sits under `@media (hover: hover) and (pointer: fine)`: Tailwind's `hover:` does this; custom CSS must wrap its `:hover` (`tests/unit/hover.test.ts` fails otherwise). iOS applies `:hover` on a tap, and a tap whose hover moves or changes things can lose its click. Touch gets instant pressed feedback instead (`active:` colour or shadow, never movement).
- State never by colour alone: chips and badges carry icon and word; late cards say «Atrasado»; a field's error has an icon and the word «Error».
- Inputs: visible label, `aria-invalid` + `aria-describedby` error text, `inputMode` for numbers.
- `lang="es-CR"`, usted, plain words. Decorative layers `aria-hidden`.
- Respect `prefers-reduced-motion` (see Motion).

## Anti-slop list

Never: purple or blue gradients · glassmorphism or backdrop blur · cards with a coloured left-border accent · vermilion as a large background inside the app · the default centred hero with a gradient blob · a three-column icon feature grid · default font pairs (Inter + anything) · fake testimonials, logos or invented stats · marketing filler ("revolucione su taller") · emoji as icons · soft drop shadows (only the ink offset and `shadow-lifted`).

## Adding a component

1. Check `/design`; extend an existing component before adding one.
2. shadcn primitive: `pnpm dlx shadcn@latest add <name>`, then restyle: 2 px ink or field borders, `rounded-control`/`rounded-panel`/`rounded-pill`, tokens only, `min-h-tap`, `focus-visible:outline-3 outline-focus`, Phosphor icons.
3. Domain component: `src/components/domain/<name>.tsx`, server component unless it needs state, props in the shop's language, Spanish (usted) copy.
4. Add it with every state (default, hover, focus, pressed, disabled, loading, invalid, checked…) to `src/app/design/Guide.tsx`.
5. Run `pnpm test` (tokens and contrast), `pnpm lint`, `pnpm typecheck`; check `/design` at 1440 and 390 px; update the visual baseline (Linux, Docker).
