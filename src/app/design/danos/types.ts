/** A piece of a view, painted in order: a zone's own shape, a flat tone over it, or a line. */
export type Item = {
  d?: string;
  zone?: string;
  base?: string;
  tone?: string;
  // The zone a tone belongs to, when it takes that zone's state (a windshield's glass).
  of?: string;
  line?: string;
};
type Patch = { clip: string; edge?: string; bare?: boolean; items: Item[] };
export type Spot = { at: number[]; tag: number[]; hit?: string };
export type View = {
  width: number;
  height: number;
  patches: Patch[];
  spots: Record<string, Spot>;
  also: Record<string, Spot>;
  labels: { text: string; at: number[] }[];
};
