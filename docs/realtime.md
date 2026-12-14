# Live updates

Built in F2-F2. What's on a screen follows what others in the shop do, without a reload. F3's board builds on it. R4's design (signals only, private channels, triggers) is what was built; this page says how, and the rules a new live screen follows.

## How it works

1. **A change sends a signal, from the database.** A trigger (`live_signal`, `prisma/sql/bootstrap.sql` section 19) on `customers`, `vehicles`, `receptions`, `memberships`, `invitations` and `invitation_emails` calls `app.live_send`, which calls `realtime.send(payload, 'changed', topic, private => true)` in the change's own transaction. Realtime sends it once the transaction commits; a change rolled back sends nothing. No code path can change those tables without signalling, and no server holds a Realtime key.
2. **A signal is a kind and an id, never data:** `{ "kind": "reception", "id": "<uuid>" }`. The kinds are `access`, `customer`, `vehicle`, `reception`, `draft` (a draft started, gone or received: «En curso»'s count, F2-F5), `member` and `invitation` (`src/shared/live.ts`). No name, phone, plate or text travels through Realtime.
3. **Topics are private, and the database decides who joins them.** Realtime checks two policies on `realtime.messages` (`live_hear` for reading, `live_track` for presence) as the `authenticated` role with the person's JWT; both ask `app.live_allowed(topic, extension)`:

   | Topic                               | Who may hear it                                             | Signals                                             |
   | ----------------------------------- | ----------------------------------------------------------- | --------------------------------------------------- |
   | `person:<profile>`                  | that person                                                 | `access` (their membership changed or went)         |
   | `shop:<shop>:customers`             | any member of the shop                                      | `customer`, `vehicle`                               |
   | `shop:<shop>:team`                  | owner and admin                                             | `member`, `invitation`                              |
   | `shop:<shop>:receptions`            | owner, admin and reception                                  | `reception`, `draft`                                |
   | `shop:<shop>:reception:<reception>` | owner, admin and reception, while that reception is a draft | `reception`; presence (who is there, on which step) |

   The role is read when the person joins, from `memberships`, as it is now. Realtime checks a topic when it is joined, not on every message: a member removed, or given a role that may not hear a topic, keeps hearing the topics already joined until the client leaves them or its token expires (at most an hour). The app stops listening at once (the `person` row in "What's live": the page renders again as the server allows) and leaves such a topic when its linger ends (30 s, "Nothing is missed" below), or at once when a removal takes the person out of the shop's pages; the topics carry ids only. Presence is allowed only on a draft's topic; no browser can send a broadcast (there is no policy for it).

4. **The browser asks the server again.** A signal makes the screen call `liveRefreshAction` (`src/app/(app)/app/actions.ts`), a server action that only runs Next's `refresh()`: the page renders again and reads through `withShop`, with the roles as today. A removed member's refresh is refused like any request of theirs. One fetch at a time (`LiveProvider`): a signal heard while one is under way makes one more after it. Not `router.refresh()`: Safari drops whatever a page is fetching as soon as the person leaves it (another address, «Cerrar sesión»), and Next answers a dropped refresh by loading the page again, over where the person was going; a dropped action only fails, and is ignored (`tests/auth-e2e/live.spec.ts`, «leaving while a live update is fetched»). The action is called outside any transition of ours, so a link the person follows meanwhile opens at once («a link followed while a live update is fetched»); a save they make meanwhile waits for it, since Next runs a page's actions one at a time (one render of the page), and then goes ("A person's action during a live fetch", below). One narrow case remains: a link followed while a live fetch is under way drops it, and Next, because the dropped action refreshed, fetches the new page once more after it shows; leaving that page during that one fetch can still bring the person back to it on Safari. After a deploy the server no longer knows the action: the screen stops fetching and says so once, with «Recargar», as any action of an older page does («after a deploy, a live update asks for a reload once»).
5. **One socket per tab** (`src/components/live/hub.ts`), opened only once a screen listens, with the session's own access token from `/auth/en-vivo` (the proxy refreshes it; the browser never runs Supabase Auth). One channel per topic, however many parts of the screen hear it. A token close to its expiry is fetched again before a join.
6. **Nothing is missed between the read and the join.** Each live page calls `liveSince()` right after `connection()`, before its reads: the time its data was read, minus 2 s. The channel joins with Broadcast replay from that time (private channels only, 72 h retention, 25 messages; more than that counts as "fetch again"). A channel a screen leaves lingers 30 s, so the next screen of the same topic gets what came meanwhile from its recent signals instead of a new join.
7. **After a drop, the screen fetches again.** A rejoin, a channel closed by the server, or a replay that hit its limit is heard as `rejoined`, and every screen on that topic refreshes once. So is the first channel of a topic that Realtime refuses before it ever joined (`Unauthorized`: `app.live_allowed` said no, as for a draft discarded while its page opened): no replay can tell those screens what changed, so they ask the server once; a socket that failed is no refusal (F2-F4). A topic that had joined, dropped, and is refused on its retry does the same (F2-F5); one refusal is enough: until the topic joins again, its next refusals fetch nothing. Three errors in a row (refusals, or a connection cut while joining) leave the channel, and the topic is tried again 2 s later, then twice as long each time up to 5 minutes, while a screen still hears it; a token that could not be fetched (offline) is tried again the same way. Its join is a rejoin: the screens fetch again, so the new channel replays nothing. A token is judged fresh by the server's clock, from the skew `/auth/en-vivo` gives.

## What's live

| Screen                             | Topic                                 | What follows                                                                                                                 |
| ---------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| «En curso» in Inicio               | `receptions`                          | new drafts appear (marked), finished or discarded ones go, each shows its current step                                       |
| «Recibir» in the navigation        | `receptions` (`draft`)                | the count of drafts in progress, for the roles that receive; none at zero (F2-F5)                                            |
| «¿Es este?» in Recibir             | `customers`, `receptions`             | the plate's vehicle and owner, a draft of it started, gone or received (by their ids), and that draft's saves (by its id)    |
| Recibir's plate, no match          | `customers` (`vehicle`)               | a vehicle added, which may be the plate typed; with nothing typed, nothing (F2-F5)                                           |
| Clientes                           | `customers`                           | customers added, edited, erased; plates added or moved                                                                       |
| A customer's page                  | `customers` (that customer's id)      | their data, vehicles, trail                                                                                                  |
| A vehicle's page, history included | `customers` (that vehicle and owners) | its data, owner changes, its visits                                                                                          |
| Equipo                             | `team`                                | invitations accepted, revoked, resent; roles changed; people removed                                                         |
| Every page in a shop               | `person`                              | the person's own role changed or their removal: the page renders again as the server now allows, with a toast for a new role |
| A reception's steps and summary    | `reception:<id>`                      | presence, and steps saved by someone else (below)                                                                            |

**Not live:** the forms other than a reception's steps (a customer's or a vehicle's, «Cambiar dueño»), Ajustes, the profile and Administración. A form is one person's work until it is saved; its save already refuses a stale page. Administración is the platform's, outside any shop's topics.

### A reception two people share

- **Presence.** Each person on a draft tracks `{ p: <profile id>, step }` (ids only; names come from the page, which already lists the shop's people). The others see «Ana también está en esta recepción, en el paso 2, …» with the step's title (`ReceptionLive.tsx`, in Recibir's layout, from the address's `recepcion` and `paso`: the page stays mounted from step to step, F2-F4). The draft's `LiveRefresh` is there too, rendered before presence opens the channel: a listener that joins a channel already opening fetches the page again, so in the page, which hydrates after the layout, it fetched every step a second time on load (F2-F4). Tracking is throttled to one call every 6 s, under Realtime's 5 calls per 30 s. The `p` tracked is what the browser sends, so a member could show another's id: presence only says who else is on a draft, grants nothing, and nothing trusts it.
- **A step saved by someone else.** With nothing unsaved on this side, the step is drawn again from the new save, with «Ana actualizó este paso.»; with the cursor in one of its fields, that waits until the cursor leaves them, with no notice meanwhile. With unsaved changes nothing is replaced: a notice says who changed it, with «Ver cambios», which opens the comparison.
- **Two saves at once.** The second is refused (the draft's revision), and the dialog shows, field by field, what the other person saved next to what this one typed (`ConflictDialog.tsx`). «Usar lo de Ana» takes theirs and drops what was typed; «Guardar lo mío» saves over theirs, deliberately, and the trail says so («… guardó lo suyo sobre lo que otra persona había guardado en la recepción en curso»). The person stays on the step.
- **Discarded or received meanwhile** (F2-F3). The draft's signal draws the step again, and the draft is gone: with nothing typed the page goes to Recibir with its notice; with something typed it stays, «Esta recepción ya no está» or «Esta recepción ya se recibió», a warning notice («La descartaron mientras usted escribía.»), and what was typed, read-only, to copy (`ReceptionGone.tsx`; the text is held in the tab's memory, `carried.ts`, never sent). After a discard, «Empezar otra con esto» opens a new draft of the same vehicle on that step with the text filled in, unsaved (`restartReceptionAction`); a draft someone opened meanwhile is not written, and a warning toast says so; once that draft is gone the same tap starts the new one (F2-F4: a refusal gives the page's one-time token back). Only a live render shows this: a full load of a gone step redirects as before.
- **Without scripts,** the refused save lands on the step's address with `&conflicto=1`, the same choice as a page; what was typed waits in `reception_conflicts` (that person's, that draft's, until they choose or the draft ends), never in the address.

## A person's action during a live fetch

F2-F5. At the counter, a save that silently never goes out is the worst failure MechaBoard can have.

- **The rule.** A person's action always goes out. A link opens at once. A send, a save or a button that runs a server action, pressed while a live fetch is under way, waits for it (Next runs a page's actions one at a time, in order), its button working meanwhile, and then goes; it is never dropped, and never answered by the live fetch in its place. Nothing of ours holds or cancels it: the live fetch is one more action in Next's queue, ahead of it.
- **What F2-F4's CI showed** (phone-webkit, an invitation's send that never left): the request was never sent. The role's `Select` moved the focus to the next field one frame after the choice, when the email was already being typed in it; the email stayed empty, and the browser's `required` stopped the send. The live fetch in flight at the time had no part in it. `Select` now moves the focus only if no one has moved it meanwhile (`docs/forms.md`, "One select"). CI's history of failures around live updates holds no other case: the rest were red while their PR was being built, or unrelated; one (`shared-computer.spec.ts`, a click landing as a live fetch replaced the page with «Usted no tiene un taller», the person just removed) is a removal doing what it should.
- **Tests:** `tests/auth-e2e/live-actions.spec.ts` holds a live fetch at the door (`liveDoor`, `tests/support/live.ts`), briefly and for 2 s, and meanwhile sends an invitation, saves a reception's step and a customer, confirms a resend, follows a link, and saves while the fetch finds the person removed (the save goes out, then the page follows the removal); at phone size, on Chromium and WebKit.
- **Limit.** A server action cannot be aborted: a live fetch that never answers (a connection gone silent) holds the person's action behind it, as a slow save of their own would.

## Rules for a new live screen

1. **Signals, never data.** A new kind goes in `LiveKind` and in `app.live_signal`; its payload stays a kind and an id. A test in `tests/db/live.test.ts` checks that no message carries anything else.
2. **The database sends, from the change's transaction.** A new table that a live screen shows gets the `live_signal` trigger; never `realtime.send` from the app.
3. **A topic is authorized by `app.live_allowed`**, by membership and role, read from `memberships` now. A new topic adds its branch there and its cases to `tests/db/live.test.ts` (own shop, another shop, a removed member, a role that may not hear it, no session); `pnpm db:check-rls` refuses any other grant to `authenticated`.
4. **The screen refetches through the server.** `<LiveRefresh topic since ids kinds />` in the page; `since` is `liveSince()`, called after `connection()` and before the page's reads.
5. **Live is an enhancement.** Without scripts, or with Realtime down, the page works as before on reload. Nothing a person needs depends on a signal arriving.
6. **On screen:**
   - never change a field the person is editing (one with the cursor in it counts, typed or not: with nothing typed, the change is drawn once the cursor leaves), and never move what they are reading: new rows appear in place, briefly marked (`LiveRows`, `[data-live-new]`), and removed ones go;
   - when the record open on screen changes and the person has unsaved changes, a notice says who changed it, with «Ver cambios»; nothing is replaced under them;
   - while a confirmation is open (`ConfirmDialog`, through `useLiveHold`), the page under it stays as the person read it and fetches once it closes: the confirmation reaches the server with what they saw, so a row changed meanwhile is refused and said (`docs/design-system.md`, «Every sensitive action»), never applied over the change (`tests/auth-e2e/other-tab.spec.ts`, with live updates on). A fetch already under way when it opens still lands: a member's dialog keeps the words and the role it opened with, so the server still decides, and an invitation's closes with its row (`tests/auth-e2e/live.spec.ts`, «a confirmation open while the team changes»);
   - no toast for every change: a notice only when the change concerns what the person has open.

## What it opened

F1 left `anon` and `authenticated` with nothing, and Realtime out of the local stack. F2-F2 opens exactly this, listed in `tests/db/rules/*.txt` and checked by `pnpm db:check-rls`:

- `authenticated`: USAGE on schema `app` and EXECUTE on `app.live_allowed(text, text)` (`SECURITY DEFINER`, a boolean, nothing else).
- `realtime.messages`: the policies `live_hear` (SELECT) and `live_track` (INSERT, presence only).
- The local stack runs Realtime (`tools/auth/local-stack.mjs`); the test database stubs Realtime's schema (`tests/db/supabase-realtime.sql`).
- Hosted: **Realtime → Settings → Allow public access to channels** off, so only private channels exist (`docs/deploy.md` 2.2, step 10).

## Limits

Supabase's plans (checked 2026-12-12, supabase.com/docs/guides/realtime/limits and its usage pages):

| Plan | Peak connections           | Messages a month   | Messages a second | Joins a second |
| ---- | -------------------------- | ------------------ | ----------------- | -------------- |
| Free | 200                        | 2 million          | 100               | 100            |
| Pro  | 500 included, up to 10,000 | 5 million included | 2,500             | 2,500          |

A message is counted once sent plus once per client that receives it. A shop of five people with two tabs each is 10 connections; a reception's step save sends two signals heard by about four tabs, about 10 messages. A busy shop (30 receptions a day, everything else included) stays near 5,000 messages a day, about 150,000 a month: ten such shops fit the free plan, and Pro's included 5 million leaves room for F3's board. `docs/deploy.md` 5.12 holds the same numbers.

On our side, each signal a tab hears is one page render on the server (step 4), and a POST in the logs: the proxy's `request.post` line cannot tell a live fetch from a person's save (both carry only Next's action id), so a busy page's lines are mostly live fetches, about one per open tab per change.
