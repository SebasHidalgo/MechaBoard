import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CatalogDecisionError } from "@/server/db";
import {
  catalogCounts,
  catalogLog,
  catalogMakes,
  decideEntry,
  decideNames,
  decisionsFile,
  logTotals,
  nameProblem,
  typedEntry,
  typedText,
} from "@/server/modules/admin/catalog";
import { ForbiddenError } from "@/shared/permissions";
import { applyFiles } from "../../tools/catalog/decisions.mjs";
import { loadCatalog } from "../../tools/db/catalog-loader.mjs";
import { account, admin, cleanUp, owner } from "./support/contexts";

// The catalog's screen, through its module (src/server/modules/admin/catalog.ts); makes and texts of this run's own.
const zz = `zz-pantalla-${randomUUID().slice(0, 8)}`;
const tag = zz.slice(-8);
const [TAIGA, KOMODO] = [`Taiga ${tag}`, `Komodo ${tag}`];
let ctx: { profileId: string; aal: "aal2" };

const typed = async (
  type: string | null,
  make: string | null,
  makeOther: string | null,
  modelOther: string | null,
  seen = 1,
) => {
  await owner.query(
    `INSERT INTO vehicle_catalog_misses (key, type, make_id, make_other, model_other, seen)
     VALUES ($1, $2::vehicle_type, $3, $4, $5, $6)`,
    [
      `${type ?? ""}|${make ?? ""}|${makeOther ?? ""}|${modelOther ?? ""}|${tag}`,
      type,
      make,
      makeOther,
      modelOther,
      seen,
    ],
  );
};
const mine = async () => {
  const c = await catalogCounts(ctx);
  const own = (e: Parameters<typeof typedText>[0]) =>
    typedText(e).toLowerCase().includes(tag);
  return {
    undecided: c.undecided.filter(own),
    decided: c.decided.filter(own),
    makes: c.names.makes.filter((m) => m.id.startsWith(zz)),
    all: c,
  };
};
const group = async (text: string) => {
  const { undecided, decided } = await mine();
  return [...undecided, ...decided].find((e) => typedText(e) === text)!;
};
const name = async (id: string) =>
  (await mine()).makes.flatMap((m) => m.names).find((n) => n.id === id)!;

type File = NonNullable<Awaited<ReturnType<typeof decisionsFile>>>;
const taiga = `${zz}-taiga`;
const cuatro = `${taiga}-cuatro-added`;
const files: File[] = [];
/** The deploy of a file after the ones before it, over one make alone; the database's version stays, and its last answer goes back at the end. */
async function deployed(file: File | null) {
  const own = (id: string) => id.startsWith(taiga);
  files.push({
    ...file!,
    add: file!.add.filter((a) => own(a.id)),
    offer: file!.offer.filter((o) => own(o.model)),
    rename: Object.fromEntries(
      Object.entries(file!.rename).filter(([id]) => own(id)),
    ),
    remove: file!.remove.filter(own),
  });
  const { problems, ...built } = applyFiles(
    {
      makes: [{ id: taiga, name: TAIGA }],
      models: ["Uno", "Dos", "Tres"].map((name) => ({
        id: `${taiga}-${name.toLowerCase()}`,
        make: taiga,
        name,
        types: ["motorcycle"],
        from: ["f2-b"],
      })),
      merges: { models: {} },
    },
    files,
  );
  expect(problems).toEqual([]);
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query("SELECT version FROM vehicle_catalog_state");
    await loadCatalog(
      c,
      { ...built, version: rows[0].version },
      { scope: [taiga] },
    );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
let state: { decided: string | null; merges: object };

beforeAll(async () => {
  ctx = { profileId: await admin(), aal: "aal2" };
  state = (
    await owner.query("SELECT decided, merges FROM vehicle_catalog_state")
  ).rows[0];
  await owner.query(
    `INSERT INTO vehicle_makes (id, name) VALUES ($1 || '-taiga', $2), ($1 || '-komodo', $3)`,
    [zz, TAIGA, KOMODO],
  );
  await owner.query(
    `INSERT INTO vehicle_models (id, make_id, name, unconfirmed) VALUES
       ($1 || '-taiga-uno', $1 || '-taiga', 'Uno', true), ($1 || '-taiga-dos', $1 || '-taiga', 'Dos', true),
       ($1 || '-taiga-tres', $1 || '-taiga', 'Tres', false),
       ($1 || '-komodo-a', $1 || '-komodo', 'A', true), ($1 || '-komodo-b', $1 || '-komodo', 'B', true),
       ($1 || '-komodo-c', $1 || '-komodo', 'C', true)`,
    [zz],
  );
  await owner.query(
    `INSERT INTO vehicle_model_types (model_id, type)
     SELECT id, 'motorcycle' FROM vehicle_models WHERE make_id LIKE $1 || '%'`,
    [zz],
  );
});
afterAll(async () => {
  await owner.query(
    "UPDATE vehicle_catalog_state SET decided = $1, merges = $2",
    [state.decided, state.merges],
  );
  await owner.query(
    "DELETE FROM vehicle_catalog_decisions WHERE was ILIKE '%' || $1 || '%' OR make_id LIKE $2 || '%'",
    [tag, zz],
  );
  await owner.query(
    "DELETE FROM vehicle_catalog_misses WHERE key LIKE '%' || $1",
    [tag],
  );
  await owner.query("DELETE FROM vehicle_models WHERE make_id LIKE $1 || '%'", [
    zz,
  ]);
  await owner.query("DELETE FROM vehicle_makes WHERE id LIKE $1 || '%'", [zz]);
  await cleanUp();
});

describe("what the shops typed", () => {
  it("is one group per type and text, whatever its case or accents, the most typed first, and says no shop, person or date", async () => {
    await typed("motorcycle", null, `Ñandú ${tag}`, "Pampa 200", 3);
    await typed("motorcycle", null, `NANDU ${tag}`, "pampa200", 2);
    await typed("moped", null, `Ñandú ${tag}`, "Pampa 200", 9);
    const { undecided } = await mine();
    expect(undecided.map((e) => [e.type, typedText(e), e.seen])).toEqual([
      ["moped", `Ñandú ${tag} Pampa 200`, 9],
      ["motorcycle", `Ñandú ${tag} Pampa 200`, 5],
    ]);
    expect(Object.keys(undecided[0]).sort()).toEqual([
      "answer",
      "applied",
      "entry",
      "make",
      "makeId",
      "makeOther",
      "modelOther",
      "offered",
      "seen",
      "seq",
      "toMake",
      "toMakeId",
      "toModel",
      "toModelId",
      "type",
      "waits",
    ]);
  });

  it("opens one group with the catalog's closest names, or those closest to other words", async () => {
    await typed("suv", `${zz}-taiga`, null, `Unno ${tag}`);
    const { entry } = await group(`${TAIGA} Unno ${tag}`);
    const found = await typedEntry(ctx, entry);
    expect(found?.matches.map((m) => m.modelId)).toContain(`${zz}-taiga-uno`);
    // A model typed is never a make alone.
    expect(found?.matches.every((m) => m.modelId)).toBe(true);
    const other = await typedEntry(ctx, entry, `Komodo ${tag} B`);
    expect(other?.matches[0]).toMatchObject({
      modelId: `${zz}-komodo-b`,
      offered: false,
    });
    expect(await typedEntry(ctx, randomUUID())).toBeNull();
    expect(await typedEntry(ctx, "no-es-un-id")).toBeNull();
  });

  it("joins a make the catalog has, however it is written, and says a model it has is there", async () => {
    await typed("motorcycle", null, `taiga-${tag}`, "Cuatro");
    const e = await group(`taiga-${tag} Cuatro`);
    const refused = await decideEntry(ctx, e.entry, 0, {
      answer: "added",
      make: `TAIGA ${tag}`,
      model: "uno",
    }).catch((x: unknown) => x);
    expect(refused).toBeInstanceOf(CatalogDecisionError);
    expect(nameProblem(refused)).toEqual({
      words: "Eso ya está en el catálogo: elíjalo con «Es este».",
      ofMake: false,
    });
    // One of signs, or of letters the catalog does not read, is said at the make.
    for (const make of ["¡!", "长城"])
      expect(
        nameProblem(
          await decideEntry(ctx, e.entry, 0, {
            answer: "added",
            make,
            model: "Uno",
          }).catch((x: unknown) => x),
        ),
      ).toMatchObject({ ofMake: true });
    await decideEntry(ctx, e.entry, 0, {
      answer: "added",
      make: `TAIGA ${tag}`,
      model: "Cuatro",
    });
    expect(await group(`taiga-${tag} Cuatro`)).toMatchObject({
      answer: "added",
      toMakeId: `${zz}-taiga`,
      toMake: TAIGA,
      toModel: "Cuatro",
      applied: false,
    });
  });

  it("matches it, sets it aside and undoes it; only an answer that changes the catalog waits", async () => {
    await typed("suv", `${zz}-taiga`, null, `Doss ${tag}`);
    await typed("suv", null, `no sé ${tag}`, null);
    const [dos, unknown] = [
      await group(`${TAIGA} Doss ${tag}`),
      await group(`no sé ${tag}`),
    ];
    const before = (await mine()).all.waiting;
    await decideEntry(ctx, unknown.entry, 0, { answer: "set_aside" });
    await decideEntry(ctx, dos.entry, 0, {
      answer: "matched",
      modelId: `${zz}-taiga-dos`,
      offer: false,
    });
    expect((await mine()).all.waiting).toBe(before);
    const { seq } = await group(`${TAIGA} Doss ${tag}`);
    await decideEntry(ctx, dos.entry, seq, { answer: "undone" });
    const undone = await group(`${TAIGA} Doss ${tag}`);
    expect(undone.answer).toBeNull();
    await decideEntry(ctx, dos.entry, undone.seq, {
      answer: "matched",
      modelId: `${zz}-taiga-dos`,
      offer: true,
    });
    const after = await mine();
    expect(after.all.waiting).toBe(before + 1);
    expect(after.decided.map(typedText)).toEqual(
      expect.arrayContaining([`no sé ${tag}`, `${TAIGA} Doss ${tag}`]),
    );
    // The answer of the page left open in another tab.
    const stale = await decideEntry(ctx, dos.entry, seq, {
      answer: "undone",
    }).catch((x: unknown) => x);
    expect(stale).toMatchObject({ reason: "changed" });
    expect(nameProblem(stale)).toBeUndefined();
  });
});

describe("the names no second source confirms", () => {
  it("come by make, one without any confirmed first, with how many are left", async () => {
    const { makes } = await mine();
    expect(
      makes.map((m) => [m.name, m.known, m.left, m.names.map((n) => n.name)]),
    ).toEqual([
      [KOMODO, false, 3, ["A", "B", "C"]],
      [TAIGA, true, 2, ["Dos", "Uno"]],
    ]);
  });

  it("takes several «Está bien» together, all or none", async () => {
    const [a, b, c] = [`${zz}-komodo-a`, `${zz}-komodo-b`, `${zz}-komodo-c`];
    const { waiting } = (await mine()).all;
    await decideNames(ctx, [{ id: a, shown: 0 }], "removed");
    // Drawn before that answer: none of the three is written.
    await expect(
      decideNames(
        ctx,
        [a, b, c].map((id) => ({ id, shown: 0 })),
        "right",
      ),
    ).rejects.toMatchObject({ reason: "changed" });
    expect((await name(b)).answer).toBeNull();
    await decideNames(
      ctx,
      [b, c].map((id) => ({ id, shown: 0 })),
      "right",
    );
    const after = await mine();
    expect(after.makes[0]).toMatchObject({ id: `${zz}-komodo`, left: 0 });
    // «Está bien» changes nothing: the name removed alone waits for a deploy.
    expect(after.all.waiting).toBe(waiting + 1);
  });

  it("corrects one, and refuses a name with no letter or digit", async () => {
    const id = `${zz}-taiga-uno`;
    const refused = await decideNames(
      ctx,
      [{ id, shown: 0 }],
      "corrected",
      "···",
    ).catch((x: unknown) => x);
    expect(nameProblem(refused)).toEqual({
      words:
        "Escriba otro nombre: de 1 a 60 caracteres, con alguna letra o número.",
      ofMake: false,
    });
    await decideNames(ctx, [{ id, shown: 0 }], "corrected", " Uno   Ñ ");
    expect(await name(id)).toMatchObject({
      answer: "corrected",
      newName: "Uno Ñ",
    });
  });
});

describe("the decisions' file", () => {
  it("holds each last answer that changes the catalog, by vehicle names alone", async () => {
    const file = (await decisionsFile(ctx))!;
    expect(file.add).toContainEqual({
      id: cuatro,
      type: "motorcycle",
      makeId: `${zz}-taiga`,
      make: TAIGA,
      model: "Cuatro",
    });
    expect(file.offer).toContainEqual({
      model: `${zz}-taiga-dos`,
      type: "suv",
    });
    expect(file.remove).toContain(`${zz}-komodo-a`);
    expect(Object.keys(file).sort()).toEqual([
      "add",
      "after",
      "offer",
      "remove",
      "rename",
      "upto",
    ]);
    expect(file.rename[`${zz}-taiga-uno`]).toBe("Uno Ñ");
    const text = JSON.stringify(file);
    expect(text).not.toContain(`no sé ${tag}`);
    expect(text).not.toContain(`Doss ${tag}`);
    expect(text).not.toContain(ctx.profileId);
  });
});

describe("an answer changed after its file was downloaded", () => {
  it("waits for the next one, and the names published stay to be answered again", async () => {
    const first = await decisionsFile(ctx);
    const e = await group(`taiga-${tag} Cuatro`);
    await decideEntry(ctx, e.entry, e.seq, { answer: "undone" });
    const uno = await name(`${taiga}-uno`);
    await decideNames(ctx, [{ id: uno.id, shown: uno.seq }], "undone");
    await deployed(first);
    // Out of its group's answers, and in the catalog: Administración says whether it stays.
    expect(await group(`taiga-${tag} Cuatro`)).toMatchObject({ answer: null });
    const added = await name(cuatro);
    expect(added).toMatchObject({ name: "Cuatro", answer: null });
    expect(await name(uno.id)).toMatchObject({
      name: "Uno Ñ",
      answer: "corrected",
      newName: "Uno",
      waits: true,
    });
    const { waiting } = (await mine()).all;
    await decideNames(ctx, [{ id: cuatro, shown: added.seq }], "removed");
    expect((await mine()).all.waiting).toBe(waiting + 1);
    await deployed(await decisionsFile(ctx));
    expect(await name(cuatro)).toBeUndefined();
    expect(await name(uno.id)).toMatchObject({ name: "Uno", answer: null });
  });

  it("is said where it can be answered: a name «Quitar» took out and a later answer brings back, too", async () => {
    const dos = await name(`${taiga}-dos`);
    await decideNames(ctx, [{ id: dos.id, shown: dos.seq }], "removed");
    const file = await decisionsFile(ctx);
    const { seq } = await name(dos.id);
    await decideNames(ctx, [{ id: dos.id, shown: seq }], "undone");
    await deployed(file);
    const { all, makes } = await mine();
    expect(makes.flatMap((m) => m.names).find((n) => n.id === dos.id)).toEqual(
      expect.objectContaining({ name: "Dos", waits: true, back: true }),
    );
    await deployed(await decisionsFile(ctx));
    expect(await name(dos.id)).toMatchObject({ waits: false, back: false });
    expect((await mine()).all.waiting).toBeLessThan(all.waiting);
  });
});

describe("the trail", () => {
  it("says who answered what and when, the newest first, an undone answer too", async () => {
    const log = await catalogLog(ctx, { size: "todos" });
    const own = log.entries.filter(
      (e) => e.was.includes(tag) || e.makeName?.includes(tag),
    );
    expect(own.map((e) => e.seq)).toEqual(
      own.map((e) => e.seq).sort((a, b) => b - a),
    );
    const doss = own.filter((e) => e.was === `${TAIGA} Doss ${tag}`);
    expect(doss.map((e) => [e.answer, e.offered])).toEqual([
      ["matched", true],
      ["undone", false],
      ["matched", false],
    ]);
    expect(doss[0].actorName).toBeTruthy();
    expect(doss[0].createdAt).toBeInstanceOf(Date);
    expect((await logTotals(ctx)).catalog).toBeGreaterThanOrEqual(own.length);
    expect(await catalogLog(ctx, { page: 2, size: 5 })).toMatchObject({
      page: 2,
      first: 6,
    });
  });
});

describe("anyone but a listed admin with the second factor", () => {
  it.each([
    [
      "not listed",
      async () => ({
        profileId: await account(`no-${randomUUID()}@prueba.cr`, {
          name: "No admin",
        }),
        aal: "aal2" as const,
      }),
    ],
    [
      "without the second factor",
      async () => ({ ...ctx, aal: "aal1" as never }),
    ],
  ])("%s, reads nothing and changes nothing", async (_, who) => {
    const other = await who();
    const e = await group(`no sé ${tag}`);
    expect(await catalogCounts(other)).toMatchObject({
      undecided: [],
      decided: [],
      names: { makes: [], total: 0 },
    });
    expect(await catalogMakes(other)).toEqual([]);
    expect(await typedEntry(other, e.entry)).toBeNull();
    expect((await catalogLog(other)).total).toBe(0);
    expect(await decisionsFile(other)).toBeNull();
    await expect(
      decideEntry(other, e.entry, e.seq, { answer: "undone" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      decideNames(other, [{ id: `${zz}-taiga-dos`, shown: 0 }], "right"),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
