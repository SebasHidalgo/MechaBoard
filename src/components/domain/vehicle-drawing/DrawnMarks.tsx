import type { Drawing, Mark } from "@/lib/damage";
import { cn } from "@/lib/utils";
import { CornerView, Title } from "./CornerView";
import { needed } from "./placing";
import type { Views } from "./types";

// A drawing to read, drawn on the server: the page downloads no drawing, and none of it waits for one.
const VIEWS: Record<Drawing, () => Promise<{ default: Views }>> = {
  car: () => import("./views/car"),
  suv: () => import("./views/suv"),
  van: () => import("./views/van"),
  pickup: () => import("./views/pickup"),
  truck: () => import("./views/truck"),
  tractor: () => import("./views/tractor"),
  bus: () => import("./views/bus"),
  motorcycle: () => import("./views/motorcycle"),
  quad: () => import("./views/quad"),
  other: () => import("./views/other"),
};

/** Only the views where the marks are near, with their numbers. */
function Cornered({ views, marks }: { views: Views; marks: readonly Mark[] }) {
  const shown = needed(
    views,
    marks.map((m) => m.zone),
  );
  return (
    <div className="@container">
      <div
        className={cn(
          "grid gap-4",
          shown.length > 2
            ? "grid-cols-2 gap-x-2"
            : shown.length === 2 && "@md:grid-cols-2",
        )}
      >
        {shown.map((corner) => (
          <div key={corner} className="grid content-between gap-1">
            <Title corner={corner} />
            <CornerView
              view={views[corner]}
              marks={marks}
              gap={[0, 0, 42, 54, 54][shown.length]}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A vehicle's drawing with its marks, their list beside it where there is room. */
export async function DrawnMarks({
  drawing,
  marks,
  children,
}: {
  drawing: Drawing;
  marks: readonly Mark[];
  children: React.ReactNode;
}) {
  return (
    <div className="@container">
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 @xl:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-md">
          <Cornered views={(await VIEWS[drawing]()).default} marks={marks} />
        </div>
        {children}
      </div>
    </div>
  );
}
