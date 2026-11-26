"use client";

import { Check, Copy, Link2, MessageCircle } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { brand } from "@/lib/brand";
import { cn } from "@/lib/utils";
import type { Role } from "@/server/db/permissions";
import {
  changeRoleAction,
  handOverAction,
  inviteAction,
  leaveAction,
  removeMemberAction,
  revokeAction,
  type ActionState,
} from "./actions";

// The team page's interactive parts. Each form posts to a server action that re-checks the
// permission; what is shown here only mirrors the map. Destructive steps ask once, inline.

type Option = { value: Role; label: string };

const selectClass = cn(
  fieldClass,
  "min-h-tap cursor-pointer appearance-none py-1 pr-9 text-app-body",
);

function Problem({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p
      role="alert"
      className="rounded-control border-2 border-danger bg-surface-raised px-3 py-2 text-app-label font-semibold text-danger"
    >
      {text}
    </p>
  );
}

// One destructive action: a plain button first, then the question with "Sí, …" and "Cancelar".
// With `blocked`, the question is replaced by the reason, and nothing can be confirmed.
function Confirm({
  label,
  confirmLabel,
  question,
  blocked,
  action,
  hidden,
  size = "sm",
}: {
  label: string;
  confirmLabel: string;
  question: string;
  blocked?: string;
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  hidden?: Record<string, string>;
  size?: "sm" | "md";
}) {
  const [asked, setAsked] = useState(false);
  const [state, submit, pending] = useActionState(action, {});
  if (!asked)
    return (
      <Button
        type="button"
        variant="outline"
        size={size}
        onClick={() => setAsked(true)}
        className="border-danger text-danger hover:bg-surface-raised"
      >
        {label}
      </Button>
    );
  return (
    <div
      role="group"
      aria-label={label}
      className="grid gap-2 rounded-control border-2 border-danger bg-surface-raised p-3"
    >
      <p className="text-app-label font-semibold">{blocked ?? question}</p>
      <Problem text={state.error} />
      <div className="flex flex-wrap gap-2">
        {!blocked && (
          <form action={submit}>
            {Object.entries(hidden ?? {}).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={pending}
            >
              {pending ? "Un momento…" : confirmLabel}
            </Button>
          </form>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setAsked(false)}
        >
          {blocked ? "Entendido" : "Cancelar"}
        </Button>
      </div>
    </div>
  );
}

export function MemberActions({
  membershipId,
  name,
  role,
  roleLabel,
  options,
  canRemove,
}: {
  membershipId: string;
  name: string;
  role: Role;
  roleLabel: string;
  options: Option[];
  canRemove: boolean;
}) {
  const [state, submit, pending] = useActionState(changeRoleAction, {});
  return (
    <div className="flex flex-wrap items-start gap-2">
      {options.length > 0 && (
        <form action={submit} className="relative">
          <input type="hidden" name="membershipId" value={membershipId} />
          <select
            name="role"
            aria-label={`Rol de ${name}`}
            key={`${role}-${state.done ?? 0}`}
            defaultValue={role}
            disabled={pending}
            onChange={(e) => e.currentTarget.form?.requestSubmit()}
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
        </form>
      )}
      {canRemove && (
        <Confirm
          label="Quitar del taller"
          confirmLabel="Sí, quitar"
          question={`${name} deja de ver el taller en cuanto confirme.`}
          action={removeMemberAction}
          hidden={{ membershipId }}
        />
      )}
      <Problem text={state.error} />
    </div>
  );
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
  // Controlled: React resets uncontrolled fields after the action, and the choice must stay.
  const [role, setRole] = useState<Role | "">(options[0]?.value ?? "");
  const issued = options.find((o) => o.value === state.linkRole)?.label ?? "";
  const message = `Le invito a ${shopName} en ${brand.name} como ${issued}. Entre con este enlace (vence en 7 días): ${state.link}`;
  return (
    <div className="grid gap-3">
      <form
        action={submit}
        className="flex flex-wrap items-end gap-2"
        onSubmit={() => setCopied(false)}
      >
        <input type="hidden" name="shopId" value={shopId} />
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
        <Button type="submit" disabled={pending} className="min-h-tap">
          <Link2 aria-hidden="true" strokeWidth={2.5} />
          {pending ? "Creando…" : "Crear enlace"}
        </Button>
      </form>
      <Problem text={state.error} />
      {state.link && (
        <div
          role="status"
          className="grid gap-3 rounded-control border-3 border-border-strong bg-accent p-3"
        >
          <p className="text-app-label font-semibold">
            Enlace listo. Se muestra una sola vez, sirve para una persona y
            vence en 7 días.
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
                  if (!document.execCommand("copy")) return;
                }
                setCopied(true);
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

export function RevokeButton({ invitationId }: { invitationId: string }) {
  const [state, submit, pending] = useActionState(revokeAction, {});
  return (
    <form action={submit} className="grid justify-items-end gap-1">
      <input type="hidden" name="invitationId" value={invitationId} />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={pending}
        className="border-danger text-danger hover:bg-surface-raised"
      >
        {pending ? "Revocando…" : "Revocar"}
      </Button>
      <Problem text={state.error} />
    </form>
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
  const [asked, setAsked] = useState(false);
  const [state, submit, pending] = useActionState(handOverAction, {});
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
    <form action={submit} className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1.5 text-app-label font-semibold">
          Nuevo dueño o dueña
          <span className="relative block">
            <select
              name="membershipId"
              value={target}
              onChange={(e) => (setTarget(e.target.value), setAsked(false))}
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
              name="stayAs"
              value={stayAs}
              onChange={(e) => (
                setStayAs(e.target.value as Role),
                setAsked(false)
              )}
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
      <Problem text={state.error} />
      {asked ? (
        <div className="grid gap-2 rounded-control border-2 border-danger bg-surface-raised p-3">
          <p className="text-app-label font-semibold">
            {who} pasa a ser dueño del taller y usted queda como {stayLabel}.
            Solo {who} podrá devolverle el taller.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={pending}
            >
              {pending ? "Traspasando…" : "Sí, traspasar"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setAsked(false)}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() => setAsked(true)}
          className="justify-self-start border-danger text-danger hover:bg-surface-raised"
        >
          Traspasar el taller
        </Button>
      )}
    </form>
  );
}

export function LeaveShop({ lastOwner }: { lastOwner: boolean }) {
  return (
    <Confirm
      label="Salir del taller"
      confirmLabel="Sí, salir"
      question="Deja de ver este taller en cuanto confirme. Para volver, alguien tendrá que invitarlo de nuevo."
      blocked={
        lastOwner
          ? "Usted es el único dueño del taller y no puede salir: el taller quedaría sin dueño. Primero traspáselo a otra persona."
          : undefined
      }
      action={leaveAction}
      size="md"
    />
  );
}
