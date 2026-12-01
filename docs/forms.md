# Forms that never send twice

A form never sends the same thing twice: not on a reload, not on a second tap. Two mechanisms, both in the action builder (`src/server/actions/build.ts`).

## Redirect after posting

A form posted before the page's scripts arrive is a plain browser POST (no `Next-Action` header). When its action answers in place (a value, not a redirect), Next renders the whole page as the POST's answer (200), and a reload posts it again. So an action that answers in place names its plain page (`after`), and a success posted without scripts ends in a 303 there: a reload is a GET.

| Action              | Lands on (without scripts)                     | The answer there (a toast, docs/design-system.md "Messages")    |
| ------------------- | ---------------------------------------------- | --------------------------------------------------------------- |
| `requestPilot`      | `/?enviado=1#demo`                             | "Recibimos su solicitud.", and the next step where the form was |
| `codeStep` (resend) | `/entrar/codigo?reenviado=1` (next)            | "Le mandamos otro código."                                      |
| `saveProfileAction` | `/app/perfil?aviso=perfil-guardado`            | "Cambios guardados."                                            |
| `updateShopAction`  | `/app/ajustes?aviso=taller-guardado`           | "Datos del taller guardados."                                   |
| `inviteAction`      | `/app/ajustes/equipo?aviso=invitacion-enviada` | "Invitación enviada.", and the invitation in the pending list   |

The marker (`enviado`, `reenviado`, or an `aviso` code from `src/lib/flash.ts`) is the only thing in the address; never a field, never the toast's words. A refusal answers in place (200), and the server renders its toast there. The other actions already end in a redirect, which Next answers with a 303 for a form posted without scripts. With scripts, every action answers in place, as before. Tested in `tests/unit/once-actions.test.ts`, `tests/e2e/pilot-form.spec.ts` and `tests/auth-e2e/sent-once.spec.ts`.

## One-time tokens

Every form that creates or sends something carries a token the server renders into it (`formToken`, `newFormToken()` in `src/server/actions/once.ts`): 32 random bytes. The action names it (`once: "<form>"`), and the builder runs the action through `once()`:

- **The key.** HMAC-SHA-256 of the form's name and its fields (sorted, without React's own and the token), keyed by the token. The same token with other fields is another submission: a page restored by the back button and sent with something else goes through.
- **The claim.** The first submission inserts the key in `form_submissions` and runs. A second one with the same key does not run: it waits for the first's answer (at most 6 s; then "Su envío anterior todavía está en camino…", `form.in_flight`) and answers as the first did (`form.replayed`): the same value, refusal or redirect, and the cookies the first set on its way (`keepCookie`; `maxAge`, never `expires`, since the answer is sealed as JSON).
- **What counts as the answer.** A value, a redirect, or a refusal that saved something (`changed`, an invitation whose email did not go out). Any other refusal or failure gives the key back, so the same submission can be tried again. Accepting an invitation answers its refusals with a redirect to the page that says why (`?error=busy`): that redirect is its answer, and the page renders a new token for the retry.
- **Its own answer to a repeat** (`replay`). Checking the sign-in code stores no session: when the same code comes again from the same page, a person the first tap signed in goes on to the first answer's page, and anyone else lands on the code page with the warning "Ese código ya se usó." (`?codigo=usado`, a toast without scripts too; it names «Otro código» only once that button can be pressed).
- **Stored hashed, sealed, expiring.** A row holds the key and the answer sealed with AES-256-GCM under a key derived from the token: the database holds neither the token nor anything readable without it (an invitation's link, the address the code went to). Rows expire after 10 minutes, a sign-in code's life: a page the back button restores later sends anew. Each claim sweeps up to 100 expired rows, skipping any another claim is sweeping (`form_submissions_sweep`, as the owner), so a backlog never stalls one (`tests/db/form-submissions.test.ts`).
- **Never logged.** The log lines name the form, never the token; a refusal's `values` leave it out.
- **One row per context.** `app_form` (bootstrap section 11) reaches only the row whose key its transaction names (`app.form_key`), and no other table (`tests/db/form-submissions.test.ts`).
- **Without a token** (a page from before this change, or the landing's form while its token streams in with scripts off entirely), the action runs as before and logs `form.untokened`.

The pilot form claims no token for a bot (its honeypot filled): it saves and sends nothing, and an endless bot leaves no rows. Its tokens live in memory under the e2e fakes (`pilotFormStore`), which log each replay. On the landing, only the token's input and the thank-you after a send without scripts stream in; the fields are in the static page, so nothing a person types is replaced.

### Adding a form that creates or sends something

1. `once: "<form>"` in its action (or `{ name, when }` for one intent); set its cookies with `keepCookie`.
2. Its page renders `newFormToken()` into a hidden `formToken` input. A page that stays after a success gets a new one: a revalidation, or a cookie the action sets, renders the page again.
3. Add the action to the list in `tests/unit/once-actions.test.ts`.

## Every form, before and after

"Before the scripts, slow" is a second tap while the first answer is late: WebKit posts it again, Chromium drops it. "Double tap" is two submissions the screen cannot stop (both before React draws the button disabled).

| Form                                   | Reload before the scripts                  | Second tap before the scripts, slow                                       | Double tap with the scripts                     | Now                                                                                                                     |
| -------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Pilot request                          | Posted again: saved and emailed again      | Saved and emailed again (WebKit)                                          | Saved and emailed twice                         | 303, token                                                                                                              |
| Sign-in: the email                     | A GET (it redirects)                       | Auth refuses the second code: the email page                              | The second is cancelled after the redirect      | Token: the code page, the cookie again                                                                                  |
| Sign-in: the code                      | A GET                                      | A used code: the person is signed out, and the page says nothing (WebKit) | Cancelled after the redirect                    | Token: the same code again says "Ese código ya se usó…", or goes on when the first signed in; "Otro código": 303, token |
| Name step                              | A GET                                      | Nothing new (the profile exists)                                          | Cancelled after the redirect                    | Token                                                                                                                   |
| Create a shop                          | A GET                                      | A second shop (WebKit)                                                    | Cancelled after the redirect                    | Token                                                                                                                   |
| Profile                                | Posted again: older values could overwrite | Saved again, same values                                                  | Saved twice, same values                        | 303                                                                                                                     |
| Shop details                           | Posted again: could undo a newer change    | Saved again, nothing new in the history                                   | Nothing new                                     | 303                                                                                                                     |
| Invite by email                        | Posted again: "ya tiene una invitación"    | The same refusal                                                          | An error toast after the success                | 303, token                                                                                                              |
| Invite by link (needs scripts)         | —                                          | —                                                                         | Two invitations, the first link lost            | Token: one invitation, its link                                                                                         |
| Accept an invitation                   | A GET                                      | "Enlace ya usado" after joining (WebKit)                                  | Cancelled after the redirect                    | Token: lands in the shop                                                                                                |
| Resend (dialog)                        | —                                          | —                                                                         | Blocked: the dialog waits on its first answer   | Token: one email                                                                                                        |
| Revoke, role, remove, hand over, leave | —                                          | —                                                                         | Blocked by the dialog; a repeat changes nothing | Unchanged: they create and send nothing                                                                                 |
| Sign out, Google, choosing a shop      | A GET                                      | Nothing new                                                               | Nothing new                                     | Unchanged                                                                                                               |
