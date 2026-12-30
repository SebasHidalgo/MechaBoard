/** A piece of a view, painted in order: a part's own shape, a flat tone over it, or a line. */
export type Item = {
  // Its path; the patch's own when it has none.
  d?: string;
  zone?: string;
  base?: string;
  tone?: string;
  // The part a tone takes its state from: a windshield's glass.
  of?: string;
  line?: string;
};
export type Patch = {
  clip: string;
  // How its own edge is drawn, when it has one.
  edge?: string;
  bare?: boolean;
  items: Item[];
};
export type Zone = {
  // What the view shows of it, whatever is in front.
  d: string;
  // Its edges over and under its roomiest place: where its name points.
  top: number[];
  foot: number[];
  // Its mark's number, where a tap gets this part.
  at?: number[];
  // Too small here for a finger: another view has it.
  far?: boolean;
  // A thumb's room round a part smaller than one.
  room?: string;
  // Only its edge shows here, along a nearer part.
  thin?: boolean;
};
export type View = {
  width: number;
  height: number;
  patches: Patch[];
  zones: Record<string, Zone>;
};
/** A vehicle from its four corners. */
export type Views = Record<
  "front_left" | "back_right" | "front_right" | "back_left",
  View
>;
