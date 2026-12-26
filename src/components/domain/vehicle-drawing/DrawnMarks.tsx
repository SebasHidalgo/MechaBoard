import { type Drawing, fromCorners, type Mark } from "@/lib/damage";
import { cn } from "@/lib/utils";
import { CornerView, Title } from "./CornerView";
import { needed } from "./placing";
import type { Views } from "./types";
import { FLAT, UnfoldedView } from "./UnfoldedView";

// A drawing to read, drawn on the server: the page downloads no drawing, and none of it waits for one.
const CORNERS = {
  car: () => import("./views/car"),
  suv: () => import("./views/suv"),
  van: () => import("./views/van"),
  pickup: () => import("./views/pickup"),
};
const FLATS = {
  truck: () => import("./flat/truck"),
  tractor: () => import("./flat/tractor"),
  bus: () => import("./flat/bus"),
  motorcycle: () => import("./flat/motorcycle"),
  quad: () => import("./flat/quad"),
  other: () => import("./flat/other"),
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
  const angled = fromCorners(drawing);
  return (
    <div className="@container">
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] items-start gap-5",
          angled
            ? "@xl:grid-cols-[20rem_minmax(0,1fr)]"
            : "@md:grid-cols-[13rem_minmax(0,1fr)]",
        )}
      >
        <div className={cn("mx-auto w-full", angled ? "max-w-md" : "max-w-52")}>
          {angled ? (
            <Cornered
              views={(await CORNERS[drawing]()).default}
              marks={marks}
            />
          ) : (
            <div className={FLAT}>
              <UnfoldedView
                g={(await FLATS[drawing]()).default}
                marks={marks}
              />
            </div>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}
