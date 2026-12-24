"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FlashCode } from "@/lib/flash";
import { chosenText } from "@/lib/vehicle-form";
import { Refusal, adminAction } from "@/server/actions/build";
import {
  answeredSince,
  decideEntry,
  decideNames,
  type EntryDecision,
  isName,
  nameProblem,
} from "@/server/modules/admin/catalog";
import { namesHref } from "./catalog-hrefs";

// The catalog's answers (docs/f2.md, "The catalog"); each one is refused by the database too without a listed admin's second factor.

const CATALOG: [string, "layout"] = ["/admin/catalogo", "layout"];
const shown = z.coerce.number().int().min(0);
const slug = z.string().regex(/^[a-z0-9-]{1,130}$/);
const text = z.string().trim().min(1).max(200);

const entryPage = (form: FormData) => {
  const entry = String(form.get("entry"));
  return z.guid().safeParse(entry).success ? groupPage(entry) : null;
};
// A name the catalog does not take is said at its field.
const rethrow = (e: unknown): never => {
  throw e;
};
const atField =
  (field: string) =>
  (e: unknown): never => {
    const words = nameProblem(e);
    if (!words) throw e;
    throw new Refusal(words, {
      tone: "warning",
      reason: "catalog:name",
      fieldErrors: { [field]: words },
    });
  };
// Every page of the catalog the browser holds shows the answer, going back too.
const done = (aviso: FlashCode, page = "/admin/catalogo"): never => {
  revalidatePath(...CATALOG);
  redirect(`${page}?aviso=${aviso}`);
};
// Answered since: its form is gone from the page as it is now, so the page is opened again and says it.
const orElse =
  (page: string, said: (e: unknown) => never = rethrow) =>
  (e: unknown): never => {
    if (!answeredSince(e)) return said(e);
    const url = new URL(page, "http://page.invalid");
    url.searchParams.set("aviso", "catalogo-cambiado" satisfies FlashCode);
    revalidatePath(...CATALOG);
    redirect(`${url.pathname}${url.search}${url.hash}`);
  };
const groupPage = (entry: string) => `/admin/catalogo/${entry}`;

/** «Agregar al catálogo»: a model, of a make it has or of a new one. */
export const addEntryAction = adminAction(
  {
    path: "/admin/catalogo",
    schema: z
      .object({
        entry: z.guid(),
        shown,
        make: z.string().max(200).default(""),
        makeOther: z.string().max(200).optional(),
        model: text,
      })
      .transform((v) => ({
        ...v,
        make:
          chosenText(
            { make: v.make, makeOther: v.makeOther },
            "make",
          )?.trim() ?? "",
      }))
      .refine((v) => v.make, { path: ["make"] }),
    fields: { make: "Falta la marca.", model: "Falta el modelo." },
    page: entryPage,
  },
  async ({ entry, shown, make, model }, { ctx }): Promise<never> => {
    await decideEntry(ctx, entry, shown, {
      answer: "added",
      make,
      model,
    }).catch(
      orElse(groupPage(entry), atField(isName(make) ? "model" : "make")),
    );
    return done("catalogo-agregado");
  },
);

/** «Es este»: a misspelling of a name the catalog has, offered for the type too when asked. */
export const matchEntryAction = adminAction(
  {
    path: "/admin/catalogo",
    schema: z.object({
      entry: z.guid(),
      shown,
      makeId: slug.optional(),
      modelId: slug.optional(),
      offer: z.literal("1").optional(),
    }),
    page: entryPage,
  },
  async ({ entry, shown, makeId, modelId, offer }, { ctx }): Promise<never> => {
    await decideEntry(ctx, entry, shown, {
      answer: "matched",
      makeId,
      modelId,
      offer: !!offer,
    }).catch(orElse(groupPage(entry)));
    return done(offer ? "catalogo-ofrecido" : "catalogo-relacionado");
  },
);

const PLAIN = {
  set_aside: "catalogo-de-lado",
  undone: "catalogo-deshecho",
} as const satisfies Record<string, FlashCode>;

/** «Dejar de lado» and «Deshacer». */
export const plainEntryAction = adminAction(
  {
    path: "/admin/catalogo",
    schema: z.object({
      entry: z.guid(),
      shown,
      answer: z.enum(["set_aside", "undone"]),
    }),
    page: entryPage,
  },
  async ({ entry, shown, answer }, { ctx }): Promise<never> => {
    const decision: EntryDecision = { answer };
    await decideEntry(ctx, entry, shown, decision).catch(
      orElse(groupPage(entry)),
    );
    return done(
      PLAIN[answer],
      answer === "undone" ? groupPage(entry) : undefined,
    );
  },
);

// Its make's page, at the name; with «Corregir» open when that is what came back.
const namePage = (form: FormData) => {
  const [make, name] = [String(form.get("make")), String(form.get("name"))];
  if (![make, name].every((v) => slug.safeParse(v).success)) return null;
  return namesHref(make, {
    name,
    correcting: form.get("answer") === "corrected",
  });
};

/** «Está bien», «Corregir», «Quitar» over a name, or the answer undone. */
export const reviewNameAction = adminAction(
  {
    path: "/admin/catalogo/nombres",
    schema: z.object({
      make: slug,
      name: slug,
      shown,
      answer: z.enum(["right", "corrected", "removed", "undone"]),
      newName: z.string().trim().max(200).optional(),
    }),
    page: namePage,
    after: (_, { make, name }) => namesHref(make, { name }),
    revalidate: [CATALOG],
  },
  async ({ make, name, shown, answer, newName }, { ctx }) => {
    await decideNames(
      ctx,
      [{ id: name, shown }],
      answer,
      answer === "corrected" ? (newName ?? "") : null,
    ).catch(
      // What was typed over a name answered since stays on screen, to save again.
      answer === "corrected"
        ? atField("newName")
        : orElse(namesHref(make, { name })),
    );
    return { answer };
  },
);

/** «Las que quedan están bien»: the names its page showed unanswered, all or none. */
export const restRightAction = adminAction(
  {
    path: "/admin/catalogo/nombres",
    schema: z.object({
      make: slug,
      names: z
        .string()
        .max(20_000)
        .regex(/^[a-z0-9-]+:\d+(,[a-z0-9-]+:\d+)*$/),
    }),
    page: (form) => {
      const make = String(form.get("make"));
      return slug.safeParse(make).success ? namesHref(make) : null;
    },
    after: (_, { make }) => namesHref(make),
    revalidate: [CATALOG],
  },
  async ({ make, names }, { ctx }) => {
    const list = names.split(",").map((n) => {
      const [id, seq] = n.split(":");
      return { id, shown: Number(seq) };
    });
    await decideNames(ctx, list, "right").catch(orElse(namesHref(make)));
    return { count: list.length };
  },
);
