// Administración's decisions, put into the catalog by its build (docs/f2.md, "The catalog"): curated/decisions.json is the screen's download, whole each time.
import { fold, slug } from "./inputs.mjs";

/** @typedef {{ id: string, make: string, name: string, types: string[], from: string[] }} Model */

/** @typedef {{ add: { id: string, type: string, make: string, model: string, makeId?: string }[], offer: { model: string, type: string }[], rename: Record<string, string>, remove: string[] }} Decisions */

/** @type {Decisions} */
export const NO_DECISIONS = { add: [], offer: [], rename: {}, remove: [] };

/** Every name as it ends first, then what reads the same is one model: no answer depends on the order of another. @param {{ makes: { id: string, name: string }[], models: Model[], merges: { models: Record<string, string> } }} base @param {Decisions} d */
export function applyDecisions(base, d) {
  /** @type {string[]} */
  const skipped = [];
  const makes = [...base.makes];
  const all = new Map(
    base.models.map((m) => [m.id, { ...m, types: [...m.types] }]),
  );
  /** @param {Model} m @param {string[]} types */
  const offer = (m, types) => {
    for (const t of types) if (!m.types.includes(t)) m.types.push(t);
  };

  for (const { id, type, make, makeId, model } of d.add) {
    let of =
      makes.find((m) => m.id === makeId) ??
      makes.find((m) => fold(m.name) === fold(make));
    if (!of) makes.push((of = { id: slug(make), name: make }));
    const known = all.get(id);
    if (known) {
      known.name = model;
      offer(known, [type]);
    } else
      all.set(id, {
        id,
        make: of.id,
        name: model,
        types: [type],
        from: ["review"],
      });
  }
  for (const [id, name] of Object.entries(d.rename)) {
    const m = all.get(id);
    if (m) m.name = name;
    else skipped.push(`rename: ${id} is no model`);
  }
  const gone = new Set(d.remove);

  /** @type {Record<string, string>} */
  const joined = {};
  /** One name is one model: the dataset's own keeps its row, then a corrected one, then an added one; a removed one never. @param {Model} m */
  const rank = (m) =>
    gone.has(m.id)
      ? 3
      : m.from.includes("review")
        ? 2
        : Object.hasOwn(d.rename, m.id)
          ? 1
          : 0;
  for (const same of Map.groupBy(
    [...all.values()],
    (m) => `${m.make}|${fold(m.name)}`,
  ).values()) {
    const [keeper, ...others] = same.sort((a, b) => rank(a) - rank(b));
    if (gone.has(keeper.id)) continue;
    for (const m of others.filter((o) => rank(o) > 0)) {
      if (!gone.delete(m.id)) offer(keeper, m.types);
      joined[m.id] = keeper.id;
      all.delete(m.id);
    }
  }
  for (const id of gone) all.delete(id);

  // A merge the dataset had goes where its model went.
  const merges = { ...base.merges.models, ...joined };
  for (const [from, to] of Object.entries(base.merges.models)) {
    merges[from] = joined[to] ?? to;
    if (!gone.has(to)) continue;
    delete merges[from];
    gone.add(from);
  }
  for (const o of d.offer) {
    const m = all.get(merges[o.model] ?? o.model);
    if (m) offer(m, [o.type]);
    else skipped.push(`offer: ${o.model} is no model`);
  }

  const models = [...all.values()];
  // A make goes with its last model: one with none is offered for nothing.
  const left = makes.filter(
    (m) =>
      models.some((x) => x.make === m.id) ||
      (base.makes.includes(m) && !base.models.some((x) => x.make === m.id)),
  );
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
    skipped,
  };
}
