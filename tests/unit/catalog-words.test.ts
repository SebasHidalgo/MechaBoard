import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { catalogSentence } from "@/app/(app)/admin/(panel)/registro/catalogo/sentence";
import {
  decisionWords,
  mismatchWords,
  typedWith,
  vehiclesWords,
} from "@/app/(app)/admin/(panel)/catalogo/words";
import type {
  CatalogLogEntry,
  CatalogMatch,
  TypedEntry,
} from "@/server/modules/admin/catalog";

// What Administración says of the catalog's answers (docs/f2.md, "The catalog").
const event: CatalogLogEntry = {
  seq: 1,
  createdAt: new Date("2026-12-24T15:00:00Z"),
  answer: "added",
  entry: null,
  type: "motorcycle",
  was: "Lifan X1",
  makeName: null,
  modelName: null,
  offered: false,
  actorName: "Ana",
};
const text = (html: string) =>
  html
    .split(/<[^>]*>/)
    .join("")
    .replaceAll("&quot;", '"');
const said = (e: Partial<CatalogLogEntry>) =>
  text(
    renderToStaticMarkup(
      createElement("p", null, catalogSentence({ ...event, ...e })),
    ),
  );

describe("the catalog's trail", () => {
  it.each<[Partial<CatalogLogEntry>, string]>([
    [
      { answer: "added", entry: "e", makeName: "Lifan", modelName: "X1" },
      "Ana agregó «Lifan X1» al catálogo, para «Motocicleta».",
    ],
    [
      {
        answer: "added",
        entry: "e",
        was: "Lifan x-1",
        makeName: "Lifan",
        modelName: "X1",
      },
      "Ana agregó «Lifan X1» al catálogo, para «Motocicleta». Lo habían escrito «Lifan x-1».",
    ],
    [
      {
        answer: "matched",
        entry: "e",
        was: "Toyota Yarris",
        makeName: "Toyota",
        modelName: "Yaris",
      },
      "Ana respondió que «Toyota Yarris» es Toyota Yaris.",
    ],
    [
      {
        answer: "matched",
        entry: "e",
        was: "Toyota Yarris",
        makeName: "Toyota",
        modelName: "Yaris",
        type: "suv",
        offered: true,
      },
      "Ana respondió que «Toyota Yarris» es Toyota Yaris, y lo ofrece también para «SUV o todoterreno».",
    ],
    [
      { answer: "matched", entry: "e", was: "Tollota", makeName: "Toyota" },
      "Ana respondió que «Tollota» es Toyota.",
    ],
    [
      { answer: "set_aside", entry: "e", was: "no sé" },
      "Ana dejó de lado «no sé».",
    ],
    [
      { answer: "undone", entry: "e", was: "no sé" },
      "Ana deshizo la respuesta sobre «no sé».",
    ],
    [
      { answer: "right", was: "X1", makeName: "Lifan" },
      "Ana dijo que el nombre Lifan X1 está bien.",
    ],
    [
      { answer: "corrected", was: "X1", makeName: "Lifan", modelName: "X-One" },
      "Ana corrigió el nombre Lifan X1: pasa a ser Lifan X-One.",
    ],
    [
      { answer: "removed", was: "X1", makeName: "Lifan" },
      "Ana quitó del catálogo el nombre Lifan X1.",
    ],
    [
      { answer: "undone", was: "X1", makeName: "Lifan" },
      "Ana deshizo la respuesta sobre el nombre Lifan X1.",
    ],
    [
      { answer: "set_aside", entry: "e", was: "no sé", actorName: null },
      "Alguien que ya no está dejó de lado «no sé».",
    ],
  ])("%j", (e, words) => expect(said(e)).toBe(words));

  it("links what was typed to its page, and no name", () => {
    const html = renderToStaticMarkup(
      createElement(
        "p",
        null,
        catalogSentence({ ...event, answer: "set_aside", entry: "abc" }),
      ),
    );
    expect(html).toContain('href="/admin/catalogo/abc"');
    expect(
      renderToStaticMarkup(
        createElement(
          "p",
          null,
          catalogSentence({ ...event, answer: "right", makeName: "Lifan" }),
        ),
      ),
    ).not.toContain("href");
  });

  it("says an answer newer than the page in words, never by its key", () => {
    const words = said({ answer: "merged" as never });
    expect(words).toBe(
      "Ana hizo un cambio que esta página todavía no sabe nombrar.",
    );
  });
});

const typed: TypedEntry = {
  entry: "e",
  type: "motorcycle",
  makeId: null,
  make: null,
  makeOther: "Lifan",
  modelOther: "X1",
  seen: 3,
  seq: 0,
  answer: null,
  toMakeId: null,
  toMake: null,
  toModelId: null,
  toModel: null,
  offered: false,
  waits: false,
  applied: false,
  moved: false,
};

describe("a group typed", () => {
  it("says which field it was typed in", () => {
    expect(typedWith(typed)).toBe("con «Otra marca»");
    expect(typedWith({ make: "Toyota" })).toBe("con «Otro modelo» de Toyota");
  });

  it.each<[Partial<TypedEntry>, string]>([
    [
      { answer: "added", toMake: "Lifan", toModel: "X1" },
      "Se agrega Lifan X1, para «Motocicleta».",
    ],
    [
      { answer: "added", toMake: "Lifan", toModel: "X1", applied: true },
      "Lifan X1 ya está en el catálogo, para «Motocicleta».",
    ],
    [
      { answer: "matched", toMake: "Toyota", toModel: "Yaris" },
      "Es Toyota Yaris, que ya está en el catálogo.",
    ],
    [
      {
        answer: "matched",
        toMake: "Toyota",
        toModel: "Yaris",
        offered: true,
      },
      "Es Toyota Yaris, y se ofrecerá también para «Motocicleta».",
    ],
    [
      {
        answer: "matched",
        toMake: "Toyota",
        toModel: "Yaris",
        offered: true,
        applied: true,
      },
      "Es Toyota Yaris, que ya se ofrece también para «Motocicleta».",
    ],
    [
      { answer: "matched", toMake: "Toyota" },
      "Es Toyota, que ya está en el catálogo.",
    ],
    [{ answer: "set_aside" }, "Quedó de lado: no entra al catálogo."],
  ])("%j", (e, words) => expect(decisionWords({ ...typed, ...e })).toBe(words));

  // Guillermo matched a car's «x55 M comp» to the BMW X5, and nothing said why it would change nothing (DANOS3).
  const x5: CatalogMatch = {
    makeId: "bmw",
    make: "BMW",
    modelId: "bmw-x5",
    model: "X5",
    offered: false,
    types: ["suv"],
  };
  it.each<[Partial<CatalogMatch>, TypedEntry["type"], string | null]>([
    [
      {},
      "automobile",
      "El BMW X5 está en el catálogo como «SUV o todoterreno», no como «Automóvil». Puede que el taller eligiera mal el tipo.",
    ],
    [
      { types: ["suv", "pickup", "van"] },
      "automobile",
      "El BMW X5 está en el catálogo como «SUV o todoterreno», «Pickup» y «Panel o furgoneta», no como «Automóvil». Puede que el taller eligiera mal el tipo.",
    ],
    [
      { modelId: null, model: null },
      "bus",
      "La marca BMW está en el catálogo como «SUV o todoterreno», no como «Autobús». Puede que el taller eligiera mal el tipo.",
    ],
    [{ offered: true }, "suv", null],
    // One typed before F2-G3 has no type to compare.
    [{}, null, null],
  ])("says why a name is not offered: %j, %s", (m, type, words) =>
    expect(mismatchWords({ ...x5, ...m }, type)).toBe(words),
  );

  const yaris = { answer: "matched", toMake: "Toyota", toModel: "Yaris" };
  const added = { answer: "added", toMake: "Lifan", toModel: "X1" };
  it.each<[object, string]>([
    [
      { ...added, waits: true },
      "Cuando se publique la próxima versión del catálogo, los talleres lo ven y los vehículos guardados con este texto pasan a ese nombre.",
    ],
    [
      { ...yaris, waits: true },
      "Cuando se publique la próxima versión del catálogo, los vehículos guardados con este texto pasan a ese nombre.",
    ],
    [
      { ...yaris, type: null, waits: true },
      "Cuando se publique la próxima versión del catálogo, los vehículos guardados con este texto cuyo tipo lo ofrece pasan a ese nombre.",
    ],
    // A make typed alone gets the make: the model that brought it to the catalog is theirs only when the text has it.
    [
      { ...added, modelOther: null, waits: true },
      "Cuando se publique la próxima versión del catálogo, los talleres lo ven y los vehículos guardados con este texto pasan a esa marca, y al modelo solo si el texto lo dice.",
    ],
    [
      { answer: "matched", toMake: "Toyota", modelOther: null, moved: true },
      "Ya se publicó: los vehículos guardados con este texto pasaron a esa marca. Los que se guarden después pasan con la próxima versión.",
    ],
    [
      { ...added, applied: true, moved: true },
      "Ya se publicó: los vehículos guardados con este texto pasaron a ese nombre. Los que se guarden después pasan con la próxima versión.",
    ],
    // No form saves a text without its type any more.
    [
      { ...yaris, type: null, moved: true },
      "Ya se publicó: los vehículos guardados con este texto cuyo tipo lo ofrece pasaron a ese nombre.",
    ],
    [
      yaris,
      "No cambia nada en los talleres: no se ofrece para «Motocicleta», así que los vehículos conservan lo que escribieron.",
    ],
    [
      { answer: "set_aside" },
      "No cambia nada en los talleres: los vehículos conservan lo que escribieron.",
    ],
  ])("says what its vehicles do: %j", (e, words) =>
    expect(vehiclesWords({ ...typed, ...e } as TypedEntry)).toBe(words),
  );
});
