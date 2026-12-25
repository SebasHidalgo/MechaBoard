import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalogWorld, type Decision, type World } from "./support/catalog";
import { teamShop } from "./support/team";

// What the shops typed as «Otra» or «Otro», moved to the catalog's name by the deploy that publishes its answer (docs/f2.md, "Vehicles saved with «Otra» or «Otro»").

const {
  zz,
  MAKE,
  model,
  people,
  op,
  world,
  vehicle,
  entries,
  review,
  decide,
  download,
  deploy,
  publish,
  typeAgain,
} = catalogWorld("moves");
const NAJA = `${zz}-naja`;
const SEGURO = `${zz}-seguro`;
type Client = pg.PoolClient;

let other: Awaited<ReturnType<typeof teamShop>>;
beforeAll(async () => {
  other = await teamShop("mover el catálogo");
});
afterAll(() => other.cleanUp());

const answer = async (c: Client, text: string, d: Decision, type?: string) => {
  const all = await entries(c, text);
  const g =
    all.find((e) => (e.model_other ?? e.make_other) === text) ??
    all.find((e) => !type || e.type === type)!;
  const said = await decide(c, g.entry, d);
  expect(said).not.toBeTypeOf("string");
};
/** The vehicle as it is saved. */
const saved = async (c: Client, id: string) =>
  (
    await c.query(
      "SELECT make_id, make_other, model_id, model_other, revision, search_car FROM vehicles WHERE id = $1",
      [id],
    )
  ).rows[0];
const car = async (c: Client, id: string) => {
  const { make_id, make_other, model_id, model_other } = await saved(c, id);
  return { make_id, make_other, model_id, model_other };
};
/** Its history's lines about the move. */
const lines = async (c: Client, id: string) =>
  (
    await c.query(
      "SELECT was, becomes, actor_id, shop_id FROM customer_events WHERE vehicle_id = $1 AND action = 'vehicle.catalogued' ORDER BY seq",
      [id],
    )
  ).rows;
/** As one person of a shop reads, by the app's own role. */
async function as(
  c: Client,
  who: { profileId: string; shopId: string },
  sql: string,
  params: unknown[],
) {
  await c.query("SAVEPOINT reader");
  await c.query("GRANT app_user TO CURRENT_USER WITH INHERIT FALSE, SET TRUE");
  await c.query(
    "SELECT set_config('app.profile_id', $1, true), set_config('app.shop_id', $2, true), set_config('role', 'app_user', true)",
    [who.profileId, who.shopId],
  );
  try {
    return (await c.query(sql, params)).rows;
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT reader");
  }
}
const onNaja = {
  make_id: zz,
  make_other: null,
  model_id: NAJA,
  model_other: null,
};

describe("a decision published moves the vehicles saved with its text", () => {
  it("added: to the new name, with what each had and has now in its history, whatever its case, accents or spaces", () =>
    world(async (c, w) => {
      const [one, two] = [
        await vehicle(c, { make: zz, modelOther: "Z ciento" }),
        await vehicle(c, { make: zz, modelOther: "z-CIENTÓ" }),
      ];
      const moped = await vehicle(c, {
        type: "moped",
        make: zz,
        modelOther: "Z ciento",
      });
      await answer(
        c,
        "cient",
        { answer: "added", makeName: MAKE, modelName: "Z 150" },
        "motorcycle",
      );
      // Decided, and not published: nothing has moved.
      expect(await car(c, one)).toMatchObject({ model_other: "Z ciento" });
      expect(await publish(w)).toMatchObject({ catalogued: 2 });
      const now = { ...onNaja, model_id: `${zz}-z150-added` };
      expect(await car(c, one)).toEqual(now);
      expect(await car(c, two)).toEqual(now);
      expect(await lines(c, one)).toEqual([
        {
          was: `${MAKE} Z ciento`,
          becomes: `${MAKE} Z 150`,
          actor_id: null,
          shop_id: people.shop.shopId,
        },
      ]);
      expect((await lines(c, two))[0]).toMatchObject({
        was: `${MAKE} z-CIENTÓ`,
      });
      // The other type's text waits for its own answer.
      expect(await car(c, moped)).toMatchObject({ model_other: "Z ciento" });
      expect(await lines(c, moped)).toEqual([]);
    }));

  it("matched: to a name the catalog has, though nothing else of it changes; the make and the model typed alike", () =>
    world(async (c, w) => {
      const id = await vehicle(c, {
        makeOther: `Marka ${zz}`,
        modelOther: "Najá",
      });
      const was = await saved(c, id);
      await answer(c, "Najá", { answer: "matched", model: NAJA });
      // It waits for a deploy, and the file it makes changes no name.
      expect((await entries(c, "Najá"))[0]).toMatchObject({
        waits: true,
        moved: false,
        applied: false,
      });
      expect(await download(c)).toMatchObject({ add: [], offer: [] });
      await publish(w);
      expect(await car(c, id)).toEqual(onNaja);
      expect(await lines(c, id)).toMatchObject([
        { was: `Marka ${zz} Najá`, becomes: `${MAKE} Naja Ñ` },
      ]);
      expect((await entries(c, "Najá"))[0]).toMatchObject({
        answer: "matched",
        waits: false,
        moved: true,
        applied: false,
      });
      // The search finds it by its new name, and a form open since before is over an older revision.
      const now = await saved(c, id);
      expect(now.search_car).toContain("naja n");
      expect(now.revision).toBe(was.revision + 1);
      // One line, the move's: never «cambió la marca», which a person does.
      expect(
        (
          await c.query(
            "SELECT action FROM customer_events WHERE vehicle_id = $1 ORDER BY seq",
            [id],
          )
        ).rows.map((r) => r.action),
      ).toEqual(["vehicle.created", "vehicle.catalogued"]);
    }));

  it("offered for one more type with its match, it moves that type's vehicles; not offered, they keep their text", () =>
    world(async (c, w) => {
      const id = await vehicle(c, {
        type: "moped",
        make: zz,
        modelOther: "najita",
      });
      await answer(c, "najita", { answer: "matched", model: NAJA });
      expect((await entries(c, "najita"))[0]).toMatchObject({ waits: false });
      expect(await download(c)).toBeNull();
      await answer(c, "najita", {
        answer: "matched",
        model: NAJA,
        offer: true,
      });
      await publish(w);
      expect(await car(c, id)).toEqual(onNaja);
    }));

  it("matched for a type that gets the name by another text's answer, published with it or long before", () =>
    world(async (c, w) => {
      const [before, beside, offers] = [
        await vehicle(c, { type: "moped", make: zz, modelOther: "najita" }),
        await vehicle(c, { type: "moped", make: zz, modelOther: "najica" }),
        await vehicle(c, { type: "moped", make: zz, modelOther: "najota" }),
      ];
      await answer(c, "najita", { answer: "matched", model: NAJA });
      await review(c, "taipan", "corrected", { name: "Taipán 250" });
      expect(await publish(w)).toMatchObject({ catalogued: 0 });
      expect((await entries(c, "najita"))[0]).toMatchObject({
        waits: false,
        moved: false,
      });
      await answer(c, "najica", { answer: "matched", model: NAJA });
      await answer(c, "najota", {
        answer: "matched",
        model: NAJA,
        offer: true,
      });
      // Said before the deploy that does it; the file offers the name once.
      for (const text of ["najita", "najica"])
        expect((await entries(c, text))[0]).toMatchObject({ waits: true });
      expect((await download(c))!.offer).toHaveLength(1);
      expect(await publish(w)).toMatchObject({ catalogued: 3 });
      for (const id of [before, beside, offers]) {
        expect(await car(c, id)).toEqual(onNaja);
        expect(await lines(c, id)).toHaveLength(1);
      }
      expect((await entries(c, "najita"))[0]).toMatchObject({ moved: true });
    }));

  it("typed after its answer was published, with the next version, whatever that one brings", () =>
    world(async (c, w) => {
      await vehicle(c, { make: zz, modelOther: "z ciento" });
      await answer(c, "z ciento", {
        answer: "added",
        makeName: MAKE,
        modelName: "Z 150",
      });
      await publish(w);
      const late = await vehicle(c, { make: zz, modelOther: "Z Ciento" });
      await review(c, "taipan", "corrected", { name: "Taipán 250" });
      expect(await publish(w)).toMatchObject({ catalogued: 1 });
      expect(await car(c, late)).toEqual({
        ...onNaja,
        model_id: `${zz}-z150-added`,
      });
    }));

  it("a make typed alone gets the make, and the model only when the text says it", () =>
    world(async (c, w) => {
      const [alone, both] = [
        await vehicle(c, { makeOther: `Zonda ${zz}` }),
        await vehicle(c, { makeOther: `Zonda ${zz} Uno Ñ` }),
      ];
      const make = { makeName: `Zonda ${zz}`, modelName: "Uno Ñ" };
      await answer(c, `Zonda ${zz}`, { answer: "added", ...make });
      const whole = (await entries(c, "Uno Ñ"))[0];
      await decide(c, whole.entry, { answer: "added", ...make });
      await publish(w);
      const zonda = (await car(c, alone)).make_id;
      expect(zonda).toMatch(/^zonda/);
      expect(await car(c, alone)).toEqual({
        ...onNaja,
        make_id: zonda,
        model_id: null,
      });
      expect(await lines(c, alone)).toMatchObject([
        { was: `Zonda ${zz}`, becomes: `Zonda ${zz}` },
      ]);
      expect((await car(c, both)).model_id).toMatch(/^zonda.*uno/);
    }));

  it("a make typed alone whose model has the make's own word gets the make alone", () =>
    world(async (c, w) => {
      const [alone, both] = [
        await vehicle(c, { makeOther: `Minimoto ${zz}` }),
        await vehicle(c, { makeOther: `Minimoto ${zz} (Minimoto)` }),
      ];
      const make = { makeName: `Minimoto ${zz}`, modelName: "Minimoto" };
      await answer(c, `Minimoto ${zz}`, { answer: "added", ...make });
      await answer(c, `Minimoto ${zz} (Minimoto)`, {
        answer: "added",
        ...make,
      });
      await publish(w);
      expect((await car(c, alone)).make_id).toMatch(/^minimoto/);
      expect((await car(c, alone)).model_id).toBeNull();
      expect((await car(c, both)).model_id).toMatch(/minimoto-added$/);
    }));

  it("a make typed alone whose model is called as the make gets the make alone", () =>
    world(async (c, w) => {
      const id = await vehicle(c, { makeOther: `Minimoto ${zz}` });
      await answer(c, `Minimoto ${zz}`, {
        answer: "added",
        makeName: `Minimoto ${zz}`,
        modelName: `Minimoto ${zz}`,
      });
      await publish(w);
      expect((await car(c, id)).make_id).toMatch(/^minimoto/);
      expect((await car(c, id)).model_id).toBeNull();
    }));

  it("a model that starts with its make's word, typed alone as the make, is that model", () =>
    world(async (c, w) => {
      const id = await vehicle(c, { makeOther: `Minimoto ${zz} Cobra` });
      await answer(c, `Minimoto ${zz} Cobra`, {
        answer: "added",
        makeName: `Minimoto ${zz}`,
        modelName: `Minimoto ${zz} Cobra`,
      });
      await publish(w);
      expect((await car(c, id)).model_id).toMatch(/cobra-added$/);
    }));

  it("a make typed alone and matched to a make, too", () =>
    world(async (c, w) => {
      const id = await vehicle(c, { makeOther: `Marka ${zz}` });
      await answer(c, `Marka ${zz}`, { answer: "matched", make: zz });
      await publish(w);
      expect(await car(c, id)).toEqual({ ...onNaja, model_id: null });
    }));

  it("one typed before the types were kept moves by its own type, unless that type's text has a group", () =>
    world(async (c, w) => {
      const text = { make: zz, modelOther: "segurote" };
      const bike = await vehicle(c, text);
      await c.query(
        "UPDATE vehicle_catalog_misses SET type = NULL, key = 'vieja-' || key WHERE model_other = 'segurote'",
      );
      // Its type has the name, and a group of its own no one answered.
      const moped = await vehicle(c, { ...text, type: "moped" });
      const old = (await entries(c, "segurote")).find((e) => !e.type)!;
      await decide(c, old.entry, { answer: "matched", model: SEGURO });
      await publish(w);
      expect(await car(c, bike)).toEqual({ ...onNaja, model_id: SEGURO });
      expect(await car(c, moped)).toMatchObject({ model_other: "segurote" });
    }));
});

describe("nothing moves", () => {
  it("for a text set aside, nor for an answer undone or changed before its deploy", () =>
    world(async (c, w) => {
      const [aside, undone, changed] = [
        await vehicle(c, { make: zz, modelOther: "no sé" }),
        await vehicle(c, { make: zz, modelOther: "najita" }),
        await vehicle(c, { make: zz, modelOther: "segurito" }),
      ];
      await answer(c, "no sé", { answer: "set_aside" });
      await answer(c, "najita", { answer: "matched", model: NAJA });
      await answer(c, "segurito", { answer: "matched", model: NAJA });
      const file = (await download(c))!;
      await answer(c, "najita", { answer: "undone" });
      await answer(c, "segurito", { answer: "matched", model: SEGURO });
      expect(await deploy(w, file)).toMatchObject({ catalogued: 0 });
      for (const [id, text] of [
        [aside, "no sé"],
        [undone, "najita"],
        [changed, "segurito"],
      ])
        expect(await car(c, id)).toEqual({
          ...onNaja,
          model_id: null,
          model_other: text,
        });
      // The answer given since goes with the next one.
      expect(await publish(w)).toMatchObject({ catalogued: 1 });
      expect(await car(c, changed)).toEqual({ ...onNaja, model_id: SEGURO });
      expect(await lines(c, undone)).toEqual([]);
      expect(await lines(c, aside)).toEqual([]);
    }));

  it("to a name removed after the file was downloaded: that file is refused, unless a group chose the name since", () =>
    world(async (c, w) => {
      const id = await vehicle(c, { make: zz, modelOther: "najita" });
      await vehicle(c, { make: zz, modelOther: "najota" });
      await answer(c, "najita", { answer: "matched", model: NAJA });
      const file = (await download(c))!;
      await review(c, "naja", "removed");
      await expect(deploy(w, file)).rejects.toThrow(
        /answered again over «.*Naja Ñ»/,
      );
      expect(await car(c, id)).toMatchObject({ model_other: "najita" });
      const then = async (run: () => Promise<void>) => {
        await c.query("SAVEPOINT way");
        const files = w.files;
        await run();
        await c.query("ROLLBACK TO SAVEPOINT way");
        w.files = files;
      };
      // Its own file takes the name out, and no vehicle goes to it.
      await then(async () => {
        expect(await publish(w)).toMatchObject({
          catalogued: 0,
          kept: 0,
          removed: { models: 1 },
        });
      });
      await then(async () => {
        await review(c, "naja", "undone");
        expect((await entries(c, "najita"))[0]).toMatchObject({
          waits: true,
          moved: false,
        });
        expect(await publish(w)).toMatchObject({ catalogued: 1 });
      });
      await then(async () => {
        await answer(c, "najota", { answer: "matched", model: NAJA });
        expect(await deploy(w, file)).toMatchObject({ catalogued: 1 });
        expect(await car(c, id)).toEqual(onNaja);
      });
      // With no vehicle to move there, nothing keeps the file out.
      await typeAgain(c, id, "otra cosa");
      expect(await deploy(w, file)).toMatchObject({ catalogued: 0 });
    }));

  it("to a name on its way out, in a version of the sources alone: refused until the new file goes beside the old", () =>
    world(async (c, w) => {
      const first = await vehicle(c, { make: zz, modelOther: "najita" });
      await answer(c, "najita", { answer: "matched", model: NAJA });
      await typeAgain(c, first, "otra cosa");
      await publish(w);
      const late = await vehicle(c, { make: zz, modelOther: "najita" });
      await review(c, "naja", "removed");
      w.base.makes = [{ id: zz, name: `Nueva ${zz}` }];
      await expect(deploy(w)).rejects.toThrow(
        /beside the files already deployed/,
      );
      expect(await publish(w)).toMatchObject({ catalogued: 0 });
      expect(w.files).toHaveLength(2);
      expect(await car(c, late)).toMatchObject({ model_other: "najita" });
    }));

  it("the refusal says the name removed, also over a make typed alone", () =>
    world(async (c, w) => {
      const text = `Zonda ${zz}`;
      const first = await vehicle(c, { makeOther: text });
      await answer(c, text, {
        answer: "added",
        makeName: text,
        modelName: "Uno Ñ",
      });
      await publish(w);
      expect((await car(c, first)).model_id).toBeNull();
      const { rows } = await c.query(
        "SELECT id FROM vehicle_models WHERE make_id = $1",
        [(await car(c, first)).make_id],
      );
      await vehicle(c, { makeOther: text });
      await review(c, rows[0].id, "removed");
      await expect(deploy(w)).rejects.toThrow(`over «${text} Uno Ñ»`);
    }));

  it("in a later deploy: one moved back by hand stays as its shop left it, until its text has a new answer", () =>
    world(async (c, w) => {
      const id = await vehicle(c, { make: zz, modelOther: "najita" });
      await answer(c, "najita", { answer: "matched", model: NAJA });
      await publish(w);
      await typeAgain(c, id, "najita");
      await review(c, "taipan", "corrected", { name: "Taipán 250" });
      expect(await publish(w)).toMatchObject({ catalogued: 0 });
      expect(await car(c, id)).toMatchObject({ model_other: "najita" });
      expect(await lines(c, id)).toHaveLength(1);
      await answer(c, "najita", { answer: "matched", model: SEGURO });
      expect(await publish(w)).toMatchObject({ catalogued: 1 });
      expect(await car(c, id)).toEqual({ ...onNaja, model_id: SEGURO });
      expect(await lines(c, id)).toHaveLength(2);
    }));

  it("in a later deploy: one put back stays, though its make has another name since", () =>
    world(async (c, w) => {
      const id = await vehicle(c, { make: zz, modelOther: "najita" });
      await answer(c, "najita", { answer: "matched", model: NAJA });
      await publish(w);
      await typeAgain(c, id, "najita");
      w.base.makes = [{ id: zz, name: `Nueva ${zz}` }];
      expect(await deploy(w)).toMatchObject({ catalogued: 0 });
      expect(await car(c, id)).toMatchObject({ model_other: "najita" });
    }));
});

describe("once for each answer, whatever else moved the vehicle", () => {
  it("one whose make was taken from the same words gets its model by the model's own answer", () =>
    world(async (c, w) => {
      const id = await vehicle(c, { makeOther: `${MAKE} najita` });
      await vehicle(c, { make: zz, modelOther: "najita" });
      await answer(c, `${MAKE} najita`, { answer: "matched", make: zz });
      await answer(c, "najita", { answer: "matched", model: NAJA });
      expect(await publish(w)).toMatchObject({ catalogued: 2 });
      expect(await car(c, id)).toEqual({ ...onNaja, model_id: null });
      await typeAgain(c, id, "najita");
      expect(await deploy(w)).toMatchObject({ catalogued: 1 });
      expect(await car(c, id)).toEqual(onNaja);
    }));

  it("one whose type changed since moves by its new type's answer", () =>
    world(async (c, w) => {
      const id = await vehicle(c, { make: zz, modelOther: "segurito" });
      const moped = { type: "moped", make: zz, modelOther: "segurito" };
      await vehicle(c, moped);
      for (const e of await entries(c, "segurito"))
        await decide(c, e.entry, { answer: "matched", model: SEGURO });
      expect(await publish(w)).toMatchObject({ catalogued: 2 });
      await c.query("UPDATE vehicles SET type = 'moped' WHERE id = $1", [id]);
      await typeAgain(c, id, "segurito");
      expect(await deploy(w)).toMatchObject({ catalogued: 1 });
      expect(await car(c, id)).toEqual({ ...onNaja, model_id: SEGURO });
    }));

  it("one put back moves by its text's new answer, though its type gets that name only later", () =>
    world(async (c, w) => {
      const solo = `${zz}-solo`;
      w.base.models.push(model("solo", "Solo", ["moped"]));
      await deploy(w);
      const id = await vehicle(c, { make: zz, modelOther: "najita" });
      await answer(c, "najita", { answer: "matched", model: NAJA });
      await publish(w);
      await typeAgain(c, id, "najita");
      await answer(c, "najita", { answer: "matched", model: solo });
      await review(c, "taipan", "corrected", { name: "Taipán 250" });
      expect(await publish(w)).toMatchObject({ catalogued: 0 });
      await vehicle(c, { make: zz, modelOther: "solito" });
      await answer(c, "solito", {
        answer: "matched",
        model: solo,
        offer: true,
      });
      expect(await publish(w)).toMatchObject({ catalogued: 2 });
      expect(await car(c, id)).toEqual({ ...onNaja, model_id: solo });
    }));
});

describe("in every shop", () => {
  it("each one's vehicles move, each history says its own, and no one reads another's: not a shop, not Administración", () =>
    world(async (c, w) => {
      const mine = await vehicle(c, { make: zz, modelOther: "Najita mía" });
      const theirs = await vehicle(c, {
        shop: other.shopId,
        make: zz,
        modelOther: "najita MÍA",
      });
      await answer(c, "najita m", { answer: "matched", model: NAJA });
      expect(await publish(w)).toMatchObject({ catalogued: 2 });
      expect(await car(c, mine)).toEqual(onNaja);
      expect(await car(c, theirs)).toEqual(onNaja);
      const read =
        "SELECT vehicle_id, was FROM customer_events WHERE action = 'vehicle.catalogued' AND vehicle_id = ANY ($1)";
      const both = [[mine, theirs]];
      expect(await as(c, people.shop.ctx.owner, read, both)).toEqual([
        { vehicle_id: mine, was: `${MAKE} Najita mía` },
      ]);
      expect(await as(c, other.ctx.owner, read, both)).toEqual([
        { vehicle_id: theirs, was: `${MAKE} najita MÍA` },
      ]);
      // R12: a mechanic reads no history.
      expect(await as(c, other.ctx.mechanic, read, both)).toEqual([]);
      for (const table of ["customer_events", "vehicles"])
        expect(await op(c, `SELECT 1 FROM ${table}`)).toBe("42501");
      // What Administración reads says a text, a name and how often: no shop, no person, no vehicle.
      const [g] = await entries(c, "najita m");
      expect(g).toMatchObject({ seen: 2 });
      expect(JSON.stringify(g)).not.toMatch(
        new RegExp([people.shop.shopId, other.shopId, mine, theirs].join("|")),
      );
    }));
});

it("no one of a shop writes such a line, and it always says both sides and by which answer", () =>
  world(async (c) => {
    const id = await vehicle(c, { make: zz, modelOther: "najita" });
    await answer(c, "najita", { answer: "matched", model: NAJA });
    const write = (
      was: string | null,
      becomes: string | null,
      action: string,
      by = "(SELECT d.id FROM vehicle_catalog_decisions d ORDER BY d.seq DESC LIMIT 1)",
    ) =>
      c
        .query("SAVEPOINT line")
        .then(() =>
          c.query(
            `INSERT INTO customer_events (shop_id, action, vehicle_id, was, becomes, decision_id) VALUES ($1, $2, $3, $4, $5, ${by})`,
            [people.shop.shopId, action, id, was, becomes],
          ),
        )
        .then(
          () => "written",
          async (e: { constraint?: string }) => {
            await c.query("ROLLBACK TO SAVEPOINT line");
            return e.constraint;
          },
        );
    const rule = "customer_events_catalogued";
    expect(await write("a", null, "vehicle.catalogued")).toBe(rule);
    expect(await write(null, "b", "vehicle.catalogued")).toBe(rule);
    expect(await write(null, null, "vehicle.catalogued")).toBe(rule);
    expect(await write("a", "b", "vehicle.updated")).toBe(rule);
    const by = "customer_events_decided";
    expect(await write("a", "b", "vehicle.catalogued", "NULL")).toBe(by);
    expect(await write(null, null, "vehicle.updated")).toBe(by);
    expect(await write("a", "b", "vehicle.catalogued")).toBe("written");
    for (const sql of [
      `INSERT INTO customer_events (shop_id, action, vehicle_id, was, becomes) VALUES ('${people.shop.shopId}', 'vehicle.catalogued', $1, 'a', 'b')`,
      "UPDATE customer_events SET becomes = 'c' WHERE vehicle_id = $1",
    ])
      await expect(
        as(c, people.shop.ctx.owner, sql, [id]),
      ).rejects.toMatchObject({ code: "42501" });
  }));
