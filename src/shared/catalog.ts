/** A name of the catalog no second source confirms, and what Administración answered of it (docs/f2.md, "The catalog"). */
export type NameUnderReview = {
  id: string;
  makeId: string;
  make: string;
  name: string;
  // Its make has a name some other source confirms.
  known: boolean;
  // A vehicle has it: it is never removed.
  used: boolean;
  // The answer the page shows, which a new one is over.
  seq: number;
  answer: "right" | "corrected" | "removed" | null;
  newName: string | null;
  // The next deploy changes it.
  waits: boolean;
  // A deploy took it out, and a later answer brings it back.
  back: boolean;
};
