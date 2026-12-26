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
export type Zone = {
  // What the view shows of it, whatever is in front.
  d: string;
  // Its edges over and under its middle, where its name points; and where its mark's words sit; 0 or the view's width, against that side.
  top: number[];
  foot: number[];
  tag?: number[];
  // A thumb's room round a part smaller than one.
  room?: string;
  // Too small here for a finger: another view has it.
  far?: boolean;
  // Only its edge shows here, along a nearer part.
  thin?: boolean;
};
export type View = {
  width: number;
  height: number;
  patches: Patch[];
  zones: Record<string, Zone>;
};
