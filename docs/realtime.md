# Live board updates (F3): a design

Not built. This is how a change on the board (a job moved, a status changed) could reach the other screens of the same shop, and only theirs, when F3 needs it. It is written against R4's setup.

## Where things stand

- The app logs in as `mechaboard_runtime` and reaches shop data only through its contexts (`docs/tenancy.md`, "Contexts"). Supabase's Data API roles, `anon` and `authenticated`, hold nothing: no table, no function, no schema `app` (`pnpm db:check-rls` fails otherwise).
- The browser holds the person's Supabase session (cookies, `@supabase/ssr`) for sign-in only; it never queries the database.
- A token lives 1 hour (`jwt_expiry`, `supabase/auth/config.json`).

## The options

### 1. Supabase Realtime Broadcast on private channels

One channel per shop, `shop:<shop_id>`, created with `{ config: { private: true } }`. Realtime decides who may join by RLS policies on `realtime.messages`, checked as the `authenticated` role with the person's JWT, using `realtime.topic()` (the channel joined) and `auth.uid()`. The server, or a trigger, sends with `realtime.send(payload, event, topic, private => true)`; no client has to be connected to send. **Realtime Settings → Allow public access: off**, so a public channel of the same name carries nothing.

- **What it opens.** The first grants ever to `authenticated`: SELECT on `realtime.messages` through one policy, and EXECUTE on one `SECURITY DEFINER` function that answers whether `auth.uid()` is a member of the topic's shop (a boolean, nothing else). `db:check-rls` would list exactly those, by name, as it lists each role's functions today.
- **Revocation.** Realtime checks the policy when a client joins and caches it for the connection: a person removed from the shop keeps receiving that channel's messages until their token expires (up to an hour) or the client sends a new one.
- **Cost.** Realtime's own quota (Peak Connections, messages); no extra request to Vercel per update.

### 2. A server-signed channel token

The server, after `withShop`, signs a short-lived token for `shop:<id>`, and the browser subscribes with it.

- **What it opens.** A signing secret on Vercel, and a channel server that checks it. Supabase Realtime authorizes with the person's Supabase JWT, not ours; making it accept our token means signing Supabase JWTs (the project's legacy secret, which asymmetric keys retire) or running another realtime service (an external provider, or long-lived connections from Vercel functions, which their limits cut).
- **Revocation.** As short as the token's life.
- **Cost.** A new secret and a new service to operate.

### 3. Plain polling

The board asks the server every few seconds through a shop action (`withShop`) whether anything changed since the version it shows (one `max(updated_at)` read), and reloads its data when it did; it pauses while the tab is hidden.

- **What it opens.** Nothing: the same context, the same rules, the same tests as every other read.
- **Revocation.** Immediate: the next poll is refused (`NotMemberError`).
- **Cost.** A request and a database transaction per screen and interval: 10 shops × 5 screens every 10 s is 300 requests a minute, against Vercel's function invocations and the database's connections; latency is the interval.

## Recommendation: Broadcast on private channels, carrying a signal only

Option 1, with one rule that makes its weak points harmless: **a broadcast never carries shop data.** Its payload is `{ "changed": "<what>" }` (jobs, the team), and the board, on that signal, reloads what it shows through the server, in `withShop`, as any page does.

- A person removed from the shop who still receives the channel for the rest of their hour learns only that something changed; their reload is refused like any request of theirs (`NotMemberError`).
- What a policy error could leak is the same: a signal, never a row.
- Updates arrive at once, with no polling load. If the socket drops, the board falls back to option 3 at a slow interval (60 s) until it reconnects, and reloads on reconnect.
- The signal comes from the database, in the same transaction as the change: a trigger on the board's tables calls `realtime.send(…, topic => 'shop:' || shop_id, private => true)` (a `SECURITY DEFINER` trigger, like the trail's). No code path can change the board without signalling, and no server holds a Realtime key.

What it opens, all of it reviewed in `tests/db/rules/*.txt` and refused otherwise by `db:check-rls`:

1. `authenticated`: USAGE on schema `app` and EXECUTE on `app.realtime_member(topic text) → boolean` (`SECURITY DEFINER`, `search_path = ''`): true only when the topic is `shop:<uuid>` and `auth.uid()` has a membership in that shop. No other grant, no table in `public`.
2. A policy on `realtime.messages`: `FOR SELECT TO authenticated USING (realtime.messages.extension = 'broadcast' AND (SELECT app.realtime_member((SELECT realtime.topic()))))`. No INSERT policy: browsers never send on a shop's channel.
3. The board's triggers, one function each, sending the signal.
4. Realtime's **Allow public access** off, as a deploy step in `docs/deploy.md` §5.12 (a dashboard setting: `pnpm auth:sync` covers Auth's settings only, and whether its token could read Realtime's would be checked then).

How it would be tested:

- **Database** (`tests/db`): `app.realtime_member` for a member, a former member, another shop's member, a malformed topic and no JWT (`request.jwt.claims` set, `SET ROLE authenticated`); `db:check-rls` refusing any other grant to `authenticated`; each trigger sending one signal, with no row data in it, from the change's own transaction.
- **The local stack** (the test database has no `realtime` schema): the policy on `realtime.messages`, with Realtime itself running (it is excluded from the stack today, `tools/auth/local-stack.mjs`).
- **End to end** (`tests/auth-e2e`): two browsers in shop A and one in shop B; a change in A reloads A's boards and not B's; a member removed in another tab gets the signal, and their reload is refused; with the socket blocked, the board still catches up at the slow interval.
