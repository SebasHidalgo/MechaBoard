import { Region, RegionList } from "@/components/ui/region";
import { ListHead } from "../parts";

// A titled list: its title beside it from 1024 px, over it below.
export function Group({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <Region className="grid gap-3 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-8">
      <div className="lg:pt-2.5">
        <ListHead title={title} count={count} />
      </div>
      <RegionList className="divide-y-2 divide-border-subtle self-start overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
        {children}
      </RegionList>
    </Region>
  );
}
