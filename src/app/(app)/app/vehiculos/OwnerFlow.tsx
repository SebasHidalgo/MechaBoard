"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { KeptForm } from "@/components/kept-form";
import { AnswerToast, toast } from "@/components/ui/toast";
import { flashOf } from "@/lib/flash";
import { useHydrated } from "@/lib/use-hydrated";
import type { ActionResult } from "@/shared/result";
import { Region, RegionTitle } from "@/components/ui/region";
import { ownerAction, searchOwnersAction } from "../clientes/actions";
import { CustomerForm } from "../clientes/CustomerForm";
import { fromSearch } from "../clientes/values";
import type { Found, Owner } from "./owner";

// A vehicle's owner, chosen inside its form (F2-F2; docs/forms.md, "A vehicle's owner"): a search, a card, and «Cliente nuevo» in place.

type Flow = {
  label: string;
  // The choice's heading: «Dueño» on its own page, a level down inside a reception's step (F2-F4).
  title: string;
  level: 2 | 3;
  // The owner now, when the vehicle has one: shown, never chosen again.
  current: string | null;
  // Before the scripts, each choice is an address of this page.
  path: string;
  keep: Record<string, string>;
  link: (set: Record<string, string>) => string;
  // The address that chooses someone, over the owner of now.
  chooseHref: (id: string) => string;
  chosen: Owner | null;
  // The owner the choice was made over; null for a vehicle with none yet.
  over: string | null;
  // The choice stands over the owner of now too.
  stand: () => void;
  // The owner the address named, gone or erased since: said at «Dueño» until another is chosen.
  gone: string | null;
  choose: (owner: Owner | null) => void;
  query: string;
  // The query was sent by Enter or «Buscar»: an identification matched (F2-F3).
  asked: boolean;
  results: Found | null;
  search: (q: string, asked?: boolean) => void;
  searching: boolean;
  failed: boolean;
  // With what the search box says, searched or not yet.
  add: (typed: string) => void;
  // Where focus goes once the flow moves, counted so the same place twice still moves it.
  focus: { to: "search" | "card"; n: number } | null;
};

const FlowContext = createContext<Flow | null>(null);
// The address's mark of a search sent by Enter or «Buscar».
const sent = (asked: boolean) => (asked ? "1" : "");
// The address's owner a choice was made over (docs/forms.md, "Someone else's save"): a reload never lends it a newer one.
const OVER = "de";

export function useOwnerFlow() {
  const flow = useContext(FlowContext);
  if (!flow) throw new Error("useOwnerFlow outside OwnerFlow");
  return flow;
}

export function OwnerFlow({
  shopId,
  param,
  path,
  keep,
  label,
  title = "Dueño",
  level = 2,
  current = null,
  chosen: first,
  over: firstOver = null,
  gone: firstGone = null,
  query: firstQuery,
  asked: firstAsked = false,
  results: firstResults,
  adding: firstAdding,
  newOwner,
  kept = "Lo que escribió del vehículo sigue ahí.",
  children,
}: {
  shopId: string;
  // The address's name for the choice: reception's `cliente`, «Cambiar dueño»'s `dueno`.
  param: string;
  path: string;
  keep: Record<string, string>;
  label: string;
  title?: string;
  level?: 2 | 3;
  current?: string | null;
  chosen: Owner | null;
  // The owner the address says the choice, or the new customer, was made over; without one, the owner now.
  over?: string | null;
  gone?: string | null;
  query: string;
  asked?: boolean;
  results: Found | null;
  adding: boolean;
  newOwner: {
    keptOwner: string;
    formToken: string;
    fields: Record<string, string>;
    answer: ActionResult<never> | null;
  };
  // What else typed stays while the new customer is written: the vehicle's form, a step's, or nothing.
  kept?: string | null;
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState(first);
  const [over, setOver] = useState(
    (first || firstAdding ? firstOver : null) ?? current,
  );
  const [gone, setGone] = useState(firstGone);
  const [query, setQuery] = useState(firstQuery);
  const [asked, setAsked] = useState(firstAsked);
  const [results, setResults] = useState(firstResults);
  const [adding, setAdding] = useState(firstAdding);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState<Flow["focus"]>(null);
  // The new customer saved in place: said as the page's address says it before the scripts.
  const [created, setCreated] = useState<Owner | null>(null);
  const added = flashOf("cliente-agregado");
  const move = (to: "search" | "card") =>
    setFocus((f) => ({ to, n: (f?.n ?? 0) + 1 }));
  const last = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  const link = (set: Record<string, string>) =>
    `${path}?${new URLSearchParams({ ...keep, ...set })}`;
  const from = (owner: string | null): Record<string, string> =>
    owner ? { [OVER]: owner } : {};
  const choice = (id: string, owner = current) => ({
    [param]: id,
    ...from(owner),
  });
  const chooseHref = (id: string) => link(choice(id));
  // The address follows the flow, so a reload or Back finds it as it was; the router keeps its page.
  const mirror = (set: Record<string, string>) => {
    const url = new URL(location.href);
    for (const k of [param, OVER, "q", "buscar", "nuevo"])
      url.searchParams.delete(k);
    for (const [k, v] of Object.entries(set)) if (v) url.searchParams.set(k, v);
    window.history.replaceState(null, "", url);
  };
  const choose = (owner: Owner | null, madeOver = current) => {
    setChosen(owner);
    setOver(madeOver);
    if (owner) setGone(null);
    move(owner ? "card" : "search");
    mirror(
      owner ? choice(owner.id, madeOver) : { q: query, buscar: sent(asked) },
    );
  };
  const stand = () => {
    setOver(current);
    if (chosen) mirror(choice(chosen.id));
  };
  const search = async (typed: string, byId = false) => {
    const q = typed.trim();
    const n = ++last.current;
    setQuery(q);
    setAsked(byId);
    setFailed(false);
    mirror({ q, buscar: sent(byId) });
    if (!q) {
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const form = new FormData();
    form.set("shopId", shopId);
    form.set("q", q);
    if (byId) form.set("buscar", "1");
    const answer = await searchOwnersAction(form).catch(() => null);
    // Typed again meanwhile: this answer is about a search no longer there.
    if (n !== last.current) return;
    setSearching(false);
    if (answer?.ok) setResults(answer.data);
    else setFailed(true);
  };
  const add = (typed: string) => {
    const q = typed.trim();
    // Typed and not searched yet: the form starts with it, and the list is ready for «Cancelar».
    if (q !== query) void search(q);
    setAdding(true);
    setOver(current);
    mirror({
      nuevo: "1",
      q,
      buscar: sent(q === query && asked),
      ...from(current),
    });
  };
  const back = (owner: Owner | null) => {
    setAdding(false);
    // Over the owner the new customer was written over, whoever has it since.
    if (owner) choose(owner, over);
    else {
      move("search");
      mirror({ q: query, buscar: sent(asked) });
    }
  };
  useEffect(() => {
    if (adding) heading.current?.focus();
  }, [adding]);

  const live = useHydrated();
  const Heading = level === 3 ? "h3" : "h2";
  const flow: Flow = {
    label,
    title,
    level,
    current,
    path,
    keep,
    link,
    chooseHref,
    chosen,
    over,
    stand,
    gone,
    choose: (owner) => choose(owner),
    query,
    asked,
    results,
    search: (q, byId) => void search(q, byId),
    searching,
    failed,
    add,
    focus: live ? focus : null,
  };
  return (
    <FlowContext value={flow}>
      {created && added && (
        <AnswerToast {...added} id="cliente-agregado" stamp={created} />
      )}
      <div hidden={adding}>{children}</div>
      {adding && (
        <Region data-new-owner className="grid gap-6">
          <div className="grid gap-1">
            <RegionTitle
              as={Heading}
              ref={heading}
              tabIndex={-1}
              className="font-display text-app-heading font-extrabold outline-none"
            >
              Cliente nuevo
            </RegionTitle>
            <p className="text-app-label text-ink-muted">
              Al guardarlo queda como dueño de este vehículo.
              {kept && ` ${kept}`}
            </p>
          </div>
          <KeptForm
            owner={newOwner.keptOwner}
            name="cliente"
            answer={newOwner.answer}
          >
            <CustomerForm
              shopId={shopId}
              formToken={newOwner.formToken}
              initial={fromSearch(query)}
              keptId={null}
              cancelHref={link(query ? { q: query } : {})}
              forOwner={{
                fields: {
                  ...newOwner.fields,
                  ...(query && { q: query }),
                  ...from(over),
                },
                chosenHref: (id) => link(choice(id, over)),
                onCreated: (owner) => {
                  setCreated(owner);
                  back(owner);
                },
                onUse: async (found) => {
                  const form = new FormData();
                  form.set("shopId", shopId);
                  form.set("id", found.id);
                  const answer = await ownerAction(form).catch(() => null);
                  if (answer?.ok && answer.data) return back(answer.data);
                  // Not reached, or gone since: the form stays as typed, and says why.
                  if (!answer)
                    toast.error(
                      "No se pudo usar ese cliente. Revise la conexión e intente de nuevo.",
                    );
                  else
                    toast.warning(
                      answer.ok
                        ? "Ese cliente ya no está en el taller."
                        : answer.error,
                    );
                },
                onCancel: () => back(null),
              }}
            />
          </KeptForm>
        </Region>
      )}
    </FlowContext>
  );
}
