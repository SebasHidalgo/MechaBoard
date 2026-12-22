import { LockKey } from "@phosphor-icons/react/dist/ssr";
import { Notice } from "@/components/ui/notice";
import type { Gate as GateState } from "@/server/modules/receptions/link-access";
import { CodeAsk, CodeNotices, type CodeSaid } from "./CodeAsk";
import { ShopContact, ShopFooter, ShopHeader } from "./parts";

// The page before the code (docs/f2.md, R10, F2-J4): the shop, why, and the address masked; nothing of the reception, before or after the scripts.
export function Gate({
  g,
  token,
  said,
  remember,
  ended,
}: {
  g: GateState;
  token: string;
  said: CodeSaid | null;
  remember: boolean;
  // «Acepto» after the session ended (F2-J4): said here, a new code asked.
  ended: boolean;
}) {
  // A locked link, or one with no address, sends no code: nothing here asks for one.
  const asks = !g.locked && g.email !== null;
  return (
    <div className="surface-app min-h-svh bg-surface">
      <ShopHeader name={g.shopName} phone={g.shopPhone} narrow />
      <main className="mx-auto grid max-w-xl gap-6 px-4 pt-6 pb-14 sm:px-8 sm:pt-10">
        {said === "salio" && (
          <Notice title="Salió de la recepción">
            {asks && "Para verla de nuevo, pida otro código."}
          </Notice>
        )}
        {ended && (
          <Notice tone="warning" title="Su sesión terminó">
            Por seguridad se cierra sola.
            {asks && " Pida un código nuevo y vuelva a aceptar."}
          </Notice>
        )}
        {!g.locked && <CodeNotices g={g} said={said} />}
        <section
          aria-labelledby="confirme"
          className="grid gap-5 rounded-panel border-2 border-border-strong bg-surface-raised p-5 sm:p-8"
        >
          <span
            aria-hidden="true"
            className="grid size-12 place-items-center rounded-pill border-2 border-border-strong bg-accent text-accent-ink"
          >
            <LockKey weight="bold" className="size-6" />
          </span>
          <div className="grid gap-2">
            <h1
              id="confirme"
              className="font-display text-app-hero font-extrabold text-balance"
            >
              {g.locked
                ? "Este enlace está bloqueado"
                : "Confirme que es usted"}
            </h1>
            <p className="text-pretty text-ink-muted">
              {g.locked
                ? "Lo bloqueamos por seguridad: se escribieron muchos códigos equivocados seguidos."
                : g.email === null
                  ? "Para proteger su información, esta recepción solo se muestra con un código que le enviamos a su correo."
                  : "Para proteger su información, antes de mostrarle esta recepción le enviamos un código a su correo."}
            </p>
          </div>
          {g.locked ? (
            <>
              <Notice
                tone="warning"
                title="Pídale al taller un enlace nuevo"
                className="wrap-anywhere"
              >
                {g.shopWhatsapp ? "Llame o escriba" : "Llame"} a {g.shopName}:
                le envía otro enlace y con ese puede entrar.
              </Notice>
              <ShopContact phone={g.shopPhone} whatsapp={g.shopWhatsapp} />
            </>
          ) : g.email === null ? (
            <>
              <Notice
                tone="warning"
                title="El taller necesita su correo"
                className="wrap-anywhere"
              >
                Para enviarle el código, {g.shopName} necesita su correo. Llame
                al taller para dárselo.
              </Notice>
              <ShopContact phone={g.shopPhone} whatsapp={g.shopWhatsapp} />
            </>
          ) : (
            <CodeAsk g={g} token={token} said={said} remember={remember} />
          )}
        </section>
        <ShopFooter shopName={g.shopName} token={token} />
      </main>
    </div>
  );
}
