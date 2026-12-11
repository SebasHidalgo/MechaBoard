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

export const VEHICLE_KINDS = [
  "car",
  "pickup_suv",
  "motorcycle",
  "truck",
  "other",
] as const;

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
