import type { SelectOption } from "@/components/ui/select";
import {
  COLOR_LABEL,
  FUEL_LABEL,
  TYPE_NOTE,
  VEHICLE_TYPE_LABEL,
} from "./customer-display";
import { TYPE_GROUPS, VEHICLE_COLORS, VEHICLE_FUELS } from "./customers";

// The vehicle form's lists, as the select shows them (docs/forms.md, "One select").

export const COMMON_TYPES = TYPE_GROUPS[0].label;

export const TYPE_OPTIONS: SelectOption[] = TYPE_GROUPS.flatMap((g) =>
  g.types.map((t) => ({
    value: t,
    label: VEHICLE_TYPE_LABEL[t],
    note: TYPE_NOTE[t],
    group: g.label,
  })),
);

// «Otro color» has no swatch: an empty ring.
export const COLOR_SWATCH: Record<string, string | null> = Object.fromEntries(
  VEHICLE_COLORS.map((c) => [
    c,
    c === "other" ? null : `var(--color-swatch-${c})`,
  ]),
);

export const COLOR_OPTIONS: SelectOption[] = VEHICLE_COLORS.map((c) => ({
  value: c,
  label: COLOR_LABEL[c],
  swatch: COLOR_SWATCH[c],
}));

export const FUEL_OPTIONS: SelectOption[] = VEHICLE_FUELS.map((f) => ({
  value: f,
  label: FUEL_LABEL[f],
}));
