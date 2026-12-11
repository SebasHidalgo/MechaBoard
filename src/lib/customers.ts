// Customers' and vehicles' fixed lists and limits, the same as their tables' (docs/f2.md, "The data model").

export const CUSTOMER_KINDS = ["person", "company"] as const;

export const ID_TYPES = [
  "cedula_fisica",
  "cedula_juridica",
  "dimex",
  "nite",
  "passport",
] as const;
export type IdType = (typeof ID_TYPES)[number];

// What the vehicle is (docs/f2.md, F2-E2); how it is registered is its plate's class (plate-class.ts).
export const VEHICLE_TYPES = [
  "automobile",
  "suv",
  "pickup",
  "motorcycle",
  "van",
  "light_truck",
  "heavy_truck",
  "tractor_unit",
  "microbus",
  "midibus",
  "bus",
  "moped",
  "quad",
  "special_equipment",
  "other",
] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

// The type's select: the common ones on opening, «Más tipos» the rest, by group.
export const TYPE_GROUPS = [
  {
    label: "Más comunes",
    types: ["automobile", "suv", "pickup", "motorcycle"],
  },
  {
    label: "Carga",
    types: ["van", "light_truck", "heavy_truck", "tractor_unit"],
  },
  { label: "Pasajeros", types: ["microbus", "midibus", "bus"] },
  { label: "Otros", types: ["moped", "quad", "special_equipment", "other"] },
] as const satisfies readonly {
  label: string;
  types: readonly VehicleType[];
}[];

/** Motorcycles, bicimotos and cuadraciclos take the motorcycle makes; every other type the car and truck makes. */
const familyOf = (type: VehicleType) =>
  type === "motorcycle" || type === "moped" || type === "quad"
    ? "motorcycle"
    : "car";
export const isVehicleType = (v: unknown): v is VehicleType =>
  (VEHICLE_TYPES as readonly unknown[]).includes(v);
/** A catalog make fits a type when it covers the type's family (vehicles_guard, MB032). */
export const makeFits = (
  make: { cars: boolean; motorcycles: boolean },
  type: VehicleType,
) => (familyOf(type) === "motorcycle" ? make.motorcycles : make.cars);
/** A catalog model fits a type of its own family; one of none, or «other» (a three-wheeler), fits every type. */
export const modelFits = (kind: string | null, type: VehicleType) =>
  !kind ||
  kind === "other" ||
  (kind === "motorcycle") === (familyOf(type) === "motorcycle");

export const VEHICLE_FUELS = [
  "gasoline",
  "diesel",
  "hybrid",
  "electric",
  "lpg",
] as const;

export const VEHICLE_COLORS = [
  "white",
  "black",
  "gray",
  "silver",
  "red",
  "blue",
  "green",
  "beige",
  "brown",
  "yellow",
  "orange",
  "other",
] as const;

export const LIMITS = {
  name: 120,
  email: 254,
  notes: 500,
  // A plate's letters and digits; a free identifier's, «Sin placa / extranjera» (R5).
  plate: 10,
  freePlate: 20,
  vin: 17,
  makeOrModel: 60,
  engine: 40,
  firstYear: 1950,
  // app.search_customers' answer, at most.
  searchResults: 20,
} as const;
