"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CANTONS, PROVINCES } from "@/lib/costa-rica";
import { outcome } from "@/lib/feedback";
import { FieldError, Picker } from "../../crear-taller/CreateShop";
import { type DetailsState, updateShopAction } from "./actions";

type Details = {
  name: string;
  province: string;
  canton: string;
  phone: string;
};
type Field = keyof Details;

// The shop's name, place and phone, edited in place by owners and admins. The same rules and
// messages as creating the shop; saving says so in a toast, a refusal in an error toast.
export function ShopDetails({
  shopId,
  initial,
}: {
  shopId: string;
  initial: Details;
}) {
  const [state, action, pending] = useActionState<DetailsState, FormData>(
    updateShopAction,
    {},
  );
  const [draft, setDraft] = useState(initial);
  const [fixed, setFixed] = useState<Field[]>([]);
  const seen = useRef(state);
  const shown = useRef(state.done ?? 0);
  useEffect(() => {
    if (seen.current === state) return;
    seen.current = state;
    setFixed([]);
    const result = outcome(shown.current, state);
    if (result === "error") toast.error(state.error);
    if (result === "success") {
      shown.current = state.done ?? 0;
      toast.success("Datos del taller guardados.");
    }
  }, [state]);
  const set = (k: Field, v: string) => {
    setDraft((d) => ({
      ...d,
      [k]: v,
      ...(k === "province" && { canton: "" }),
    }));
    setFixed((f) => [
      ...f,
      k,
      ...(k === "province" ? ["canton" as const] : []),
    ]);
  };
  const error = (k: Field) =>
    fixed.includes(k) ? undefined : state.errors?.[k];
  const cantons = CANTONS.filter((c) => c.province === draft.province);
  const unchanged = (Object.keys(initial) as Field[]).every(
    (k) => draft[k] === initial[k],
  );

  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
    >
      <input type="hidden" name="shopId" value={shopId} />
      <fieldset disabled={pending} className="grid min-w-0 gap-5">
        <div className="grid gap-1.5">
          <Label htmlFor="name">Nombre del taller</Label>
          <Input
            id="name"
            name="name"
            autoComplete="organization"
            value={draft.name}
            onChange={(e) => set("name", e.target.value)}
            maxLength={120}
            required
            aria-invalid={error("name") ? true : undefined}
            aria-describedby={error("name") ? "name-error" : undefined}
          />
          <FieldError id="name-error" text={error("name")} />
        </div>
        <fieldset className="grid gap-1.5">
          <legend className="sr-only">Dónde está el taller</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <Picker
              id="province"
              label="Provincia"
              value={draft.province}
              onChange={(v) => set("province", v)}
              invalid={!!error("canton")}
            >
              <option value="" disabled>
                Provincia
              </option>
              {PROVINCES.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </Picker>
            <Picker
              id="canton"
              label="Cantón"
              value={draft.canton}
              onChange={(v) => set("canton", v)}
              disabled={!draft.province}
              invalid={!!error("canton")}
            >
              <option value="" disabled>
                Cantón
              </option>
              {cantons.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </Picker>
          </div>
          <FieldError id="canton-error" text={error("canton")} />
        </fieldset>
        <div className="grid gap-1.5">
          <Label htmlFor="phone">
            Teléfono del taller
            <span className="font-normal text-ink-muted">
              (8 dígitos, fijo o celular)
            </span>
          </Label>
          <Input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={draft.phone}
            onChange={(e) => set("phone", e.target.value)}
            required
            aria-invalid={error("phone") ? true : undefined}
            aria-describedby={error("phone") ? "phone-error" : undefined}
          />
          <FieldError id="phone-error" text={error("phone")} />
        </div>
      </fieldset>
      <Button
        type="submit"
        size="lg"
        className="w-full sm:w-auto sm:justify-self-start"
        disabled={pending || unchanged}
      >
        {pending ? "Guardando…" : "Guardar cambios"}
      </Button>
    </form>
  );
}
