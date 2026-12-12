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
import { ownerAction, searchOwnersAction } from "../clientes/actions";
import { CustomerForm } from "../clientes/CustomerForm";
import { fromSearch } from "../clientes/values";
import type { Found, Owner } from "./owner";

// A vehicle's owner, chosen inside its form (F2-F2; docs/forms.md, "A vehicle's owner"): a search, a card, and «Cliente nuevo» in place.

type Flow = {
  label: string;
  // The owner now, when the vehicle has one: shown, never chosen again.
  current: string | null;
  // Before the scripts, each choice is an address of this page.
  param: string;
  path: string;
  keep: Record<string, string>;
  link: (set: Record<string, string>) => string;
  chosen: Owner | null;
  // The owner the address named, gone or erased since: said at «Dueño» until another is chosen.
  gone: string | null;
  choose: (owner: Owner | null) => void;
  query: string;
  results: Found | null;
  search: (q: string) => void;
  searching: boolean;
  failed: boolean;
  add: () => void;
  // Where focus goes once the flow moves, counted so the same place twice still moves it.
  focus: { to: "search" | "card"; n: number } | null;
};

const FlowContext = createContext<Flow | null>(null);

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
  current = null,
  chosen: first,
  gone: firstGone = null,
  query: firstQuery,
  results: firstResults,
  adding: firstAdding,
  newOwner,
  children,
}: {
  shopId: string;
  // The address's name for the choice: reception's `cliente`, «Cambiar dueño»'s `dueno`.
  param: string;
  path: string;
  keep: Record<string, string>;
  label: string;
  current?: string | null;
  chosen: Owner | null;
  gone?: string | null;
  query: string;
  results: Found | null;
  adding: boolean;
  newOwner: {
    keptOwner: string;
    formToken: string;
    fields: Record<string, string>;
    answer: ActionResult<never> | null;
  };
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState(first);
  const [gone, setGone] = useState(firstGone);
  const [query, setQuery] = useState(firstQuery);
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
  const asked = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  const link = (set: Record<string, string>) =>
    `${path}?${new URLSearchParams({ ...keep, ...set })}`;
  // The address follows the flow, so a reload or Back finds it as it was; the router keeps its page.
  const mirror = (set: Record<string, string>) => {
    const url = new URL(location.href);
    for (const k of [param, "q", "nuevo"]) url.searchParams.delete(k);
    for (const [k, v] of Object.entries(set)) if (v) url.searchParams.set(k, v);
    window.history.replaceState(null, "", url);
  };
  const choose = (owner: Owner | null) => {
    setChosen(owner);
    if (owner) setGone(null);
    move(owner ? "card" : "search");
    mirror(owner ? { [param]: owner.id } : { q: query });
  };
  const search = async (typed: string) => {
    const q = typed.trim();
    const n = ++asked.current;
    setQuery(q);
    setFailed(false);
    mirror({ q });
    if (!q) {
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const form = new FormData();
    form.set("shopId", shopId);
    form.set("q", q);
    const answer = await searchOwnersAction(form).catch(() => null);
    // Typed again meanwhile: this answer is about a search no longer there.
    if (n !== asked.current) return;
    setSearching(false);
    if (answer?.ok) setResults(answer.data);
    else setFailed(true);
  };
  const add = () => {
    setAdding(true);
    mirror({ nuevo: "1", q: query });
  };
  const back = (owner: Owner | null) => {
    setAdding(false);
    if (owner) choose(owner);
    else {
      move("search");
      mirror({ q: query });
    }
  };
  useEffect(() => {
    if (adding) heading.current?.focus();
  }, [adding]);

  const live = useHydrated();
  const flow: Flow = {
    label,
    current,
    param,
    path,
    keep,
    link,
    chosen,
    gone,
    choose,
    query,
    results,
    search: (q) => void search(q),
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
        <section aria-labelledby="nuevo-dueno" className="grid gap-6">
          <div className="grid gap-1">
            <h2
              id="nuevo-dueno"
              ref={heading}
              tabIndex={-1}
              className="font-display text-app-heading font-extrabold outline-none"
            >
              Cliente nuevo
            </h2>
            <p className="text-app-label text-ink-muted">
              Al guardarlo queda como dueño de este vehículo. Lo que escribió
              del vehículo sigue ahí.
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
                fields: { ...newOwner.fields, ...(query && { q: query }) },
                chosenHref: (id) => link({ [param]: id }),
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
        </section>
      )}
    </FlowContext>
  );
}
