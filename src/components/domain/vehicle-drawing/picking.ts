import type { Mark } from "@/lib/damage";

/** How step 5 chooses parts on a drawing, whichever it is. */
export type Pick = {
  // Before the scripts the drawing is a picture, laid out as it will be.
  live: boolean;
  // «Sin daños visibles» holds it: the keyboard still reaches each part and hears why (`describedBy`).
  held: boolean;
  describedBy?: string;
  active: string | null;
  // The shape tapped, or none from the keyboard.
  onZone: (zone: string, shape?: Element) => void;
};
export type DrawingProps = {
  // The drawing's parts, in the form's order.
  zones: readonly string[];
  marks: readonly Mark[];
  // None: a picture to read.
  pick?: Pick;
};
