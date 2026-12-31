"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OptionButton, OptionTiles } from "@/components/ui/option-tiles";
import { WAYS, type Way } from "./data";

// Who said yes, and how (R5): the same two questions wherever an approval is written down.
export function WhoAndHow({
  id,
  who,
  way,
  onWho,
  onWay,
}: {
  id: string;
  who: string;
  way: Way;
  onWho: (who: string) => void;
  onWay: (way: Way) => void;
}) {
  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-quien`}>¿Quién contestó?</Label>
        <Input
          id={`${id}-quien`}
          value={who}
          onChange={(e) => onWho(e.target.value)}
        />
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-app-label font-bold">¿Por dónde?</legend>
        <OptionTiles>
          {(Object.keys(WAYS) as Way[]).map((w) => (
            <OptionButton key={w} pressed={way === w} onClick={() => onWay(w)}>
              {WAYS[w]}
            </OptionButton>
          ))}
        </OptionTiles>
      </fieldset>
    </div>
  );
}
