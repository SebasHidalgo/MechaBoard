import { plateShown } from "@/lib/customer-display";
import type { VehicleValues } from "./VehicleForm";

export const EMPTY: VehicleValues = {
  plate: "",
  noPlate: "",
  kind: "car",
  make: "",
  model: "",
  year: "",
  color: "",
  fuel: "",
  engine: "",
  vin: "",
};

/** A saved vehicle as its form shows it. */
export function valuesOf(v: {
  plate: string;
  noPlate: boolean;
  kind: string;
  make: { name: string } | null;
  makeOther: string | null;
  model: { name: string } | null;
  modelOther: string | null;
  year: number | null;
  color: string | null;
  fuel: string | null;
  engine: string | null;
  vin: string | null;
}): VehicleValues {
  return {
    plate: plateShown(v.plate, v.noPlate),
    noPlate: v.noPlate ? "on" : "",
    kind: v.kind,
    make: v.make?.name ?? v.makeOther ?? "",
    model: v.model?.name ?? v.modelOther ?? "",
    year: v.year ? String(v.year) : "",
    color: v.color ?? "",
    fuel: v.fuel ?? "",
    engine: v.engine ?? "",
    vin: v.vin ?? "",
  };
}
