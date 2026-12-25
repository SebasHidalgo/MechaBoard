// Administración's decisions, put into the catalog by its build (docs/f2.md, "The catalog's decisions"): each file of curated/decisions says what changes over what the ones before it published.
import { fold } from "./inputs.mjs";

/** @typedef {{ id: string, make: string, name: string, types: string[], from: string[] }} Model */

/** @typedef {{ after: string | null, upto: string, add: { id: string, type: string, makeId: string, make: string, model: string }[], offer: { model: string, type: string }[], rename: Record<string, string>, remove: string[] }} DecisionsFile the last answer published when it was downloaded, the last one it holds, and what changes between them */

/** @param {{ makes: { id: string, name: string }[], models: Model[], merges: { models: Record<string, string> }, removed?: string[] }} base with what the dataset's own hand merged and removed @param {DecisionsFile[]} files in any order */
export function applyFiles(base, files) {
  /** @type {string[]} */
  const problems = [];
  const makes = new Map(base.makes.map((m) => [m.id, m]));
  const models = new Map(
    base.models.map((m) => [m.id, { ...m, types: [...m.types] }]),
  );
  const merges = new Map(Object.entries(base.merges.models));
  // The hand's word: no answer brings back or moves what it took out.
  const byHand = new Set([
    ...Object.keys(base.merges.models),
    ...(base.removed ?? []),
  ]);
  /** @type {Set<string>} */
  const removed = new Set();
  /** Each one a file took out, as it was: it may come back, with its own types. @type {Map<string, Model>} */
  const out = new Map();

  /** @param {Model} m @param {string} type */
  const offer = (m, type) => {
    if (!m.types.includes(type)) m.types.push(type);
  };
  /** @param {string} id @param {string} name @param {string[]} [types] */
  const back = (id, name, types) => {
    const was = out.get(id);
    if (!was) return false;
    merges.delete(id);
    removed.delete(id);
    models.set(id, { ...was, name, types: types ?? was.types });
    return true;
  };
  /** @param {string} id @param {string} [into] the one it joins; without it, it leaves the catalog, and what had joined it too */
  const takeOut = (id, into) => {
    const m = models.get(id);
    if (m) out.set(id, m);
    models.delete(id);
    for (const from of [id, ...merges.keys()]) {
      if (from !== id && merges.get(from) !== id) continue;
      if (into) merges.set(from, into);
      else merges.delete(from);
      if (into) removed.delete(from);
      else removed.add(from);
    }
  };

  /** @param {DecisionsFile} f */
  const apply = (f) => {
    /** Every name as it ends first: no answer of a file depends on the order of another. @type {Map<string, number>} */
    const touched = new Map();
    for (const { id, type, makeId, make, model } of f.add) {
      const there = makes.get(makeId);
      if (!there || !base.makes.includes(there))
        makes.set(makeId, { id: makeId, name: make });
      const m = models.get(id);
      if (m) {
        m.name = model;
        offer(m, type);
      } else if (!back(id, model, [type]))
        models.set(id, {
          id,
          make: makeId,
          name: model,
          types: [type],
          from: ["review"],
        });
      touched.set(id, 2);
    }
    for (const [id, name] of Object.entries(f.rename)) {
      if (byHand.has(id)) continue;
      const m = models.get(id);
      if (m) m.name = name;
      // Joined by the files before to a name the dataset gained since: it has its own again.
      else if (!back(id, name))
        problems.push(`decisions: ${id} to correct is no model`);
      touched.set(id, 1);
    }
    for (const id of f.remove) if (!byHand.has(id)) takeOut(id);

    /** One name is one model: the one this file left alone keeps its row, then one corrected, then one added. @param {Model} m */
    const key = (m) => `${m.make}|${fold(m.name)}`;
    const named = Map.groupBy(models.values(), key);
    for (const id of touched.keys()) {
      const m = models.get(id);
      if (!m) continue;
      const [keeper, ...others] = (named.get(key(m)) ?? []).sort(
        (a, b) => (touched.get(a.id) ?? 0) - (touched.get(b.id) ?? 0),
      );
      for (const o of others) {
        if (touched.has(o.id) && models.has(o.id)) takeOut(o.id, keeper.id);
      }
    }
    // One removed joins whichever has its name now, brought by a file or by hand: a vehicle may still have it. It lends no type.
    const live = new Map([...models.values()].map((m) => [key(m), m.id]));
    for (const id of removed) {
      const was = out.get(id);
      const into = was && live.get(key(was));
      if (!into) continue;
      out.set(id, { ...was, types: [] });
      takeOut(id, into);
    }
    for (const { model, type } of f.offer) {
      const m =
        models.get(model) ??
        out.get(model) ??
        models.get(merges.get(model) ?? "");
      if (m) offer(m, type);
      else if (!byHand.has(model))
        problems.push(`decisions: ${model} to offer is no model`);
    }
  };

  /** @type {Map<string | null, DecisionsFile>} */
  const waiting = new Map();
  for (const f of files) {
    if (waiting.has(f.after))
      problems.push(`decisions: two files start at ${f.after}`);
    waiting.set(f.after, f);
  }
  /** @type {string[]} */
  const decided = [];
  for (let f = waiting.get(null); f; f = waiting.get(f.upto)) {
    waiting.delete(f.after);
    apply(f);
    decided.push(f.upto);
  }
  for (const f of waiting.values())
    problems.push(`decisions: no file ends at ${f.after}, where one starts`);

  // Lent while they are joined, and no longer: each keeps its own.
  for (const [id, into] of merges)
    for (const type of out.get(id)?.types ?? []) {
      const m = models.get(into);
      if (m) offer(m, type);
    }

  // A make goes with its last model: one with none is offered for nothing.
  const used = new Set([...models.values()].map((m) => m.make));
  const empty = [...makes.values()].filter(
    (m) =>
      !used.has(m.id) &&
      !(base.makes.includes(m) && !base.models.some((x) => x.make === m.id)),
  );
  const kept = [...makes.values()].filter((m) => !empty.includes(m));
  for (const m of empty) {
    const twin = kept.find((x) => fold(x.name) === fold(m.name));
    if (twin)
      problems.push(
        `decisions: ${m.name} was ${m.id}, and a vehicle may still have it; ${twin.id} takes that id`,
      );
  }
  return {
    makes: kept,
    models: [...models.values()],
    merges: {
      models: Object.fromEntries(merges),
      byHand: Object.keys(base.merges.models).sort(),
    },
    removed: {
      makes: empty.map((m) => m.id).sort(),
      models: [...removed].sort(),
    },
    decided,
    problems,
  };
}
