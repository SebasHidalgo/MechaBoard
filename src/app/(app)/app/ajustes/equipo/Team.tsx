"use client";

import { Check, Copy, Link2, Mail, MessageCircle } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fieldClass } from "@/components/ui/field";
import { brand } from "@/lib/brand";
import { describeRoleChange } from "@/lib/role-text";
import { cn } from "@/lib/utils";
import type { Role } from "@/server/db/permissions";
import {
  changeRoleAction,
  handOverAction,
  inviteAction,
  leaveAction,
  removeMemberAction,
  resendAction,
  revokeAction,
  type ActionState,
} from "./actions";

// The team page's interactive parts. Each form posts to a server action that re-checks the
// permission; what is shown here only mirrors the map. Every sensitive action goes through
// ConfirmDialog, and every outcome through the design system's toasts.

type Option = { value: Role; label: string };

const selectClass = cn(
  fieldClass,
  "min-h-tap cursor-pointer appearance-none py-1 pr-9 text-app-body",
);

// Feedback for a server action: a success toast once per completed call, an error toast per failure.
function useFeedback(state: ActionState, success: string) {
  const seen = useRef(state.done ?? 0);
  useEffect(() => {
    if (state.done && state.done !== seen.current) {
      seen.current = state.done;
      toast.success(success);
    }
  }, [state.done, success]);
  useEffect(() => {
    if (state.error) toast.error(state.error);
  }, [state]);
}

function Chevron() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="pointer-events-none absolute top-1/2 right-2.5 size-5 -translate-y-1/2"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

// A row on its way out collapses and fades before the server's answer removes it: no jump.
const leaving =
  "transition-[opacity,transform,grid-template-rows,padding,border-color] duration-(--duration-base) ease-standard";

// One member: name and role, the role select (confirmed before it applies) and "Quitar".
export function MemberRow({
  membershipId,
  name,
  role,
  roleLabel,
  options,
  canRemove,
  self,
}: {
  membershipId: string;
  name: string;
  role: Role;
  roleLabel: string;
  options: Option[];
  canRemove: boolean;
  self: boolean;
}) {
  const [change, submitChange] = useActionState(changeRoleAction, {});
  const [chosen, setChosen] = useState<Role | null>(null);
  const [asking, setAsking] = useState(false);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  useFeedback(change, `Rol de ${name} cambiado.`);
  const collapsed = gone;
  const chosenLabel = options.find((o) => o.value === chosen)?.label ?? "";
  const diff = chosen ? describeRoleChange(role, chosen) : null;
  return (
    <li
      data-leaving={collapsed || undefined}
      aria-busy={busy || undefined}
      className={cn(
        "grid grid-rows-[1fr] rounded-panel border-3 border-border-strong bg-surface-raised p-4",
        leaving,
        busy && "opacity-60",
        collapsed && "grid-rows-[0fr] border-transparent p-0 opacity-0",
      )}
    >
      <div className="grid gap-3 overflow-hidden sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          <p className="truncate font-display text-app-title font-black font-stretch-88%">
            {name}
            {self && (
              <span className="ml-2 font-sans text-app-label font-semibold text-ink-muted">
                (usted)
              </span>
            )}
          </p>
          <p className="mt-1 text-app-label font-semibold text-ink-muted">
            {roleLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {options.length > 0 && (
            <span className="relative block">
              <select
                aria-label={`Rol de ${name}`}
                value={chosen ?? role}
                onChange={(e) => setChosen(e.target.value as Role)}
                className={selectClass}
              >
                <option value={role}>{roleLabel}</option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <Chevron />
            </span>
          )}
          {canRemove && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
              className="border-danger text-danger hover:bg-surface-raised"
            >
              Quitar del taller
            </Button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={chosen !== null}
        // Cancelling puts the select back where it was.
        onOpenChange={(o) => !o && setChosen(null)}
        title={`Cambiar el rol de ${name}`}
        description={`${name} pasa de ${roleLabel} a ${chosenLabel}.`}
        confirmLabel="Sí, cambiar"
        destructive={!!diff && diff.losses.length > 0}
        action={(form) => {
          submitChange(form);
          setChosen(null);
        }}
        hidden={{ membershipId, role: chosen ?? role }}
      >
        {diff && (
          <div className="grid gap-2 text-app-label">
            {diff.gains.length > 0 && (
              <p>
                <b>Podrá</b> {diff.gains.join(", ")}.
              </p>
            )}
            {diff.losses.length > 0 && (
              <p>
                <b>Dejará de poder</b> {diff.losses.join(", ")}.
              </p>
            )}
            {diff.gains.length === 0 && diff.losses.length === 0 && (
              <p>Sus permisos no cambian; solo el nombre del rol.</p>
            )}
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`¿Quitar a ${name} del taller?`}
        description={`${name} deja de ver el taller en cuanto confirme. Para volver, alguien tendrá que invitarle de nuevo.`}
        confirmLabel="Sí, quitar"
        destructive
        action={async (form) => {
          // Called directly: the row leaves the list when the server answers, and the toast
          // must still arrive. Until then the row is pending; a refusal leaves it in place.
          setBusy(true);
          const r = await removeMemberAction({}, form);
          setBusy(false);
          if (r.error) return void toast.error(r.error);
          setGone(true);
          setAsking(false);
          toast.success(`${name} ya no está en el taller.`);
        }}
        hidden={{ membershipId }}
      />
    </li>
  );
}

export function InvitePanel({
  options,
  shopName,
  shopId,
}: {
  options: Option[];
  shopName: string;
  shopId: string;
}) {
  const [state, submit, pending] = useActionState(inviteAction, {});
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<"email" | "link">("email");
  // Controlled: React resets uncontrolled fields after the action, and the choice must stay.
  const [role, setRole] = useState<Role | "">(options[0]?.value ?? "");
  const issued = options.find((o) => o.value === state.linkRole)?.label ?? "";
  const message = `Le invito a ${shopName} en ${brand.name} como ${issued}. Entre con este enlace (vence en 7 días): ${state.link}`;
  useEffect(() => {
    if (state.link) toast.success("Enlace de invitación creado.");
  }, [state.link]);
  useEffect(() => {
    if (state.sent) toast.success(`Invitación enviada a ${state.sent}.`);
  }, [state.sent, state.done]);
  useEffect(() => {
    if (state.error) toast.error(state.error);
    if (state.warning) toast.warning(state.warning);
  }, [state]);
  const modes = [
    { value: "email", label: "Por correo", Icon: Mail },
    { value: "link", label: "Por enlace", Icon: Link2 },
  ] as const;
  return (
    <div className="grid gap-3">
      <div
        role="radiogroup"
        aria-label="Cómo invitar"
        className="grid grid-cols-2 gap-2"
      >
        {modes.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={mode === m.value}
            onClick={() => setMode(m.value)}
            className={cn(
              "flex min-h-tap cursor-pointer items-center justify-center gap-2 rounded-control border-2 border-border-strong px-3 font-bold transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
              mode === m.value
                ? "bg-accent text-accent-ink"
                : "bg-surface-raised",
            )}
          >
            <m.Icon aria-hidden="true" strokeWidth={2.5} className="size-5" />
            {m.label}
          </button>
        ))}
      </div>
      <form
        action={submit}
        className="flex flex-wrap items-end gap-2"
        onSubmit={() => setCopied(false)}
      >
        <input type="hidden" name="shopId" value={shopId} />
        <input type="hidden" name="mode" value={mode} />
        {mode === "email" && (
          <label className="grid w-full gap-1.5 text-app-label font-semibold">
            Correo de la persona
            <input
              type="email"
              name="email"
              required
              autoComplete="off"
              inputMode="email"
              disabled={pending}
              placeholder="nombre@gmail.com"
              className={cn(fieldClass, "min-h-tap font-normal")}
            />
          </label>
        )}
        <label className="grid min-w-40 flex-1 gap-1.5 text-app-label font-semibold">
          Rol de la persona invitada
          <span className="relative block">
            <select
              name="role"
              value={role}
              disabled={pending}
              className={cn(selectClass, "font-normal")}
              onChange={(e) => setRole(e.target.value as Role)}
            >
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <Chevron />
          </span>
        </label>
        <Button
          type="submit"
          disabled={pending}
          aria-busy={pending || undefined}
          className="min-h-tap"
        >
          {mode === "email" ? (
            <Mail aria-hidden="true" strokeWidth={2.5} />
          ) : (
            <Link2 aria-hidden="true" strokeWidth={2.5} />
          )}
          {mode === "email"
            ? pending
              ? "Enviando…"
              : "Enviar invitación"
            : pending
              ? "Creando…"
              : "Crear enlace"}
        </Button>
      </form>
      {state.link && mode === "link" && (
        <div
          role="status"
          className="grid gap-3 rounded-control border-3 border-border-strong bg-accent p-3"
        >
          <p className="text-app-label font-semibold">
            Enlace listo para {issued}. Se muestra una sola vez, sirve para una
            persona y vence en 7 días.
          </p>
          <input
            id="invite-link"
            readOnly
            aria-label="Enlace de invitación"
            value={state.link}
            onFocus={(e) => e.currentTarget.select()}
            className={cn(fieldClass, "min-h-tap text-app-label")}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Button asChild variant="ink">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle aria-hidden="true" strokeWidth={2.5} />
                Enviar por WhatsApp
              </a>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                const field = document.getElementById(
                  "invite-link",
                ) as HTMLInputElement | null;
                // Plain-http pages (the local e2e) have no clipboard API: the selection fallback.
                const ok = await navigator.clipboard
                  ?.writeText(state.link!)
                  .then(
                    () => true,
                    () => false,
                  );
                if (!ok) {
                  field?.select();
                  if (!document.execCommand("copy")) {
                    toast.error(
                      "No pudimos copiar. Seleccione el enlace y cópielo.",
                    );
                    return;
                  }
                }
                setCopied(true);
                toast.success("Enlace copiado.");
              }}
            >
              {copied ? (
                <Check aria-hidden="true" strokeWidth={2.5} />
              ) : (
                <Copy aria-hidden="true" strokeWidth={2.5} />
              )}
              {copied ? "Enlace copiado" : "Copiar enlace"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// One pending invitation with its "Revocar", confirmed first.
export function InvitationRow({
  invitationId,
  roleLabel,
  detail,
  email,
  emailFailed = false,
  canRevoke,
}: {
  invitationId: string;
  roleLabel: string;
  detail: string;
  email: string | null;
  emailFailed?: boolean;
  canRevoke: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [resending, setResending] = useState(false);
  const [gone, setGone] = useState(false);
  const collapsed = gone;
  return (
    <li
      data-leaving={collapsed || undefined}
      className={cn(
        "grid grid-rows-[1fr] rounded-control border-2 border-border-strong bg-surface-raised p-3",
        leaving,
        collapsed && "grid-rows-[0fr] border-transparent p-0 opacity-0",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 overflow-hidden">
        <div className="min-w-0">
          <p className="font-bold">
            {roleLabel}
            {email && (
              <span className="font-normal text-ink-muted"> · {email}</span>
            )}
          </p>
          {emailFailed && (
            <p className="text-app-label font-semibold text-danger">
              No se pudo enviar
            </p>
          )}
          <p className="text-app-label text-ink-muted">{detail}</p>
        </div>
        {canRevoke && (
          <div className="flex flex-wrap gap-2">
            {email && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={(e) => (e.currentTarget.focus(), setResending(true))}
              >
                {emailFailed ? "Reintentar" : "Reenviar"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
              className="border-danger text-danger hover:bg-surface-raised"
            >
              Revocar
            </Button>
          </div>
        )}
      </div>
      {email && (
        <ConfirmDialog
          open={resending}
          onOpenChange={setResending}
          title={
            emailFailed
              ? `¿Reintentar el envío a ${email}?`
              : `¿Reenviar la invitación a ${email}?`
          }
          description="Le llega un correo nuevo con un enlace nuevo; el anterior deja de servir."
          confirmLabel={emailFailed ? "Sí, reintentar" : "Sí, reenviar"}
          action={async (form) => {
            const r = await resendAction({}, form);
            setResending(false);
            if (r.error) return void toast.error(r.error);
            toast.success(`Invitación reenviada a ${email}.`);
          }}
          hidden={{ invitationId }}
        />
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`¿Revocar la invitación de ${roleLabel}?`}
        description="El enlace deja de servir de inmediato. Si hace falta, puede crear otro."
        confirmLabel="Sí, revocar"
        destructive
        action={async (form) => {
          const r = await revokeAction({}, form);
          if (r.error) return void toast.error(r.error);
          setGone(true);
          setAsking(false);
          toast.success("Invitación revocada.");
        }}
        hidden={{ invitationId }}
      />
    </li>
  );
}

export function HandOver({
  members,
  stayOptions,
}: {
  members: { membershipId: string; name: string }[];
  stayOptions: Option[];
}) {
  const [target, setTarget] = useState(members[0]?.membershipId ?? "");
  const [stayAs, setStayAs] = useState<Role>(stayOptions[0]?.value ?? "admin");
  const [asking, setAsking] = useState(false);
  const who = members.find((m) => m.membershipId === target)?.name ?? "";
  const stayLabel = stayOptions.find((o) => o.value === stayAs)?.label ?? "";
  if (members.length === 0)
    return (
      <p className="text-ink-muted">
        Para traspasar el taller, primero invite a la persona que lo va a
        recibir.
      </p>
    );
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1.5 text-app-label font-semibold">
          Nuevo dueño o dueña
          <span className="relative block">
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className={cn(selectClass, "font-normal")}
            >
              {members.map((m) => (
                <option key={m.membershipId} value={m.membershipId}>
                  {m.name}
                </option>
              ))}
            </select>
            <Chevron />
          </span>
        </label>
        <label className="grid gap-1.5 text-app-label font-semibold">
          Usted queda como
          <span className="relative block">
            <select
              value={stayAs}
              onChange={(e) => setStayAs(e.target.value as Role)}
              className={cn(selectClass, "font-normal")}
            >
              {stayOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <Chevron />
          </span>
        </label>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
        className="justify-self-start border-danger text-danger hover:bg-surface-raised"
      >
        Traspasar el taller
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`¿Traspasar el taller a ${who}?`}
        description={`${who} pasa a ser dueño del taller y usted queda como ${stayLabel}. Solo ${who} podrá devolverle el taller.`}
        confirmLabel="Sí, traspasar"
        destructive
        action={async (form) => {
          const r = await handOverAction({}, form);
          if (r.error) return void toast.error(r.error);
          setAsking(false);
          toast.success(`Taller traspasado a ${who}.`);
        }}
        hidden={{ membershipId: target, stayAs }}
      />
    </div>
  );
}

export function LeaveShop({
  lastOwner,
  shopId,
}: {
  lastOwner: boolean;
  shopId: string;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="md"
        onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
        className="border-danger text-danger hover:bg-surface-raised"
      >
        Salir del taller
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="¿Salir de este taller?"
        description="Deja de ver este taller en cuanto confirme. Para volver, alguien tendrá que invitarle de nuevo."
        confirmLabel="Sí, salir"
        destructive
        blocked={
          lastOwner
            ? "Usted es el único dueño del taller y no puede salir: el taller quedaría sin dueño. Primero traspáselo a otra persona."
            : undefined
        }
        action={async () => {
          // On success the action redirects; only a refusal comes back.
          const r = await leaveAction(shopId);
          if (r?.error) toast.error(r.error);
        }}
      />
    </>
  );
}
