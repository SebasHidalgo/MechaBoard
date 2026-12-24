// Administración's decisions, put into the catalog by its build (docs/f2.md, "The catalog"): curated/decisions.json is the screen's download, whole each time.
import { fold, modelId, slug } from "./inputs.mjs";

/** @typedef {{ id: string, make: string, name: string, types: string[], from: string[] }} Model */

/** @typedef {{ add: { type: string, make: string, model: string, makeId?: string }[], offer: { model: string, type: string }[], right: string[], rename: Record<string, string>, remove: string[] }} Decisions */

/** @type {Decisions} */
export const NO_DECISIONS = {
  add: [],
  offer: [],
  right: [],
  rename: {},
  remove: [],
};

/** @param {{ makes: { id: string, name: string }[], models: Model[], merges: { models: Record<string, string> } }} base @param {Decisions} d */
export function applyDecisions(base, d) {
  /** @type {string[]} */
  const problems = [];
  const makes = [...base.makes];
  const all = new Map(
    base.models.map((m) => [m.id, { ...m, types: [...m.types] }]),
  );
  const merges = { ...base.merges.models };
  /** @param {string} what @param {string} id */
  const found = (what, id) => {
    const m = all.get(merges[id] ?? id);
    if (!m) problems.push(`decisions: ${what}: ${id} is no model`);
    return m;
  };
  /** @param {Model} m @param {string[]} types */
  const offer = (m, types) => {
    for (const t of types) if (!m.types.includes(t)) m.types.push(t);
  };
  /** @param {Model} m */
  const reviewed = (m) => {
    m.from = [...m.from.filter((s) => s !== "review"), "review"];
  };
  /** @param {string} make @param {string} name @param {string} [but] */
  const named = (make, name, but) =>
    [...all.values()].find(
      (m) => m.id !== but && m.make === make && fold(m.name) === fold(name),
    );

  const gone = new Set(d.remove.filter((id) => found("remove", id)));
  const renamed = Object.entries(d.rename).flatMap(([id, name]) => {
    const m = found("rename", id);
    if (m) m.name = name;
    return m ? [m] : [];
  });
  // After every new name is in place, so two may trade them: one that is another's joins it.
  for (const m of renamed) {
    reviewed(m);
    const twin = named(m.make, m.name, m.id);
    if (twin && gone.has(twin.id)) {
      problems.push(
        `decisions: rename: ${m.id} takes the name of ${twin.id}, removed and maybe in use; merge it by hand`,
      );
    } else if (twin) {
      merges[m.id] = twin.id;
      offer(twin, m.types);
      reviewed(twin);
      all.delete(m.id);
    }
  }
  for (const id of d.right) {
    const m = found("right", id);
    if (m) reviewed(m);
  }
  for (const id of gone) all.delete(id);
  for (const o of d.offer) {
    const m = found("offer", o.model);
    if (m) offer(m, [o.type]);
  }
  for (const a of d.add) {
    let make = makes.find((m) =>
      a.makeId ? m.id === a.makeId : fold(m.name) === fold(a.make),
    );
    if (!make) makes.push((make = { id: slug(a.make), name: a.make }));
    const there = named(make.id, a.model);
    if (there) offer(there, [a.type]);
    else {
      const id = modelId(make.id, a.model);
      gone.delete(id);
      all.set(id, {
        id,
        make: make.id,
        name: a.model,
        types: [a.type],
        from: ["review"],
      });
    }
  }
  const models = [...all.values()];
  // A make goes with its last model: one with none is offered for nothing.
  const left = makes.filter((m) => {
    const had = base.models.some((x) => x.make === m.id);
    return !had || models.some((x) => x.make === m.id);
  });
  return {
    makes: left,
    models,
    merges: { models: merges },
    removed: {
      makes: makes
        .filter((m) => !left.includes(m))
        .map((m) => m.id)
        .sort(),
      models: [...gone].sort(),
    },
    problems,
  };
}
