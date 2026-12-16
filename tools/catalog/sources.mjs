// What each source's own class can say of our types (docs/f2.md, "The catalog"): a model confirmed by one is named there.

// vPIC's vehicle types (vpic.nhtsa.dot.gov, U.S. Government work): coarse, so each covers several of ours.
export const VPIC_TYPES = {
  "Passenger Car": ["automobile"],
  "Multipurpose Passenger Vehicle (MPV)": [
    "suv",
    "automobile",
    "van",
    "microbus",
  ],
  Truck: ["pickup", "van", "light_truck", "heavy_truck", "tractor_unit"],
  Bus: ["microbus", "midibus", "bus"],
  Motorcycle: ["motorcycle", "moped", "quad", "other"],
  "Off Road Vehicle": ["quad", "motorcycle"],
  "Low Speed Vehicle (LSV)": ["other", "quad"],
  "Incomplete Vehicle": [
    "light_truck",
    "heavy_truck",
    "tractor_unit",
    "midibus",
    "bus",
  ],
};

// Wikidata's body classes (CC0), as subclass-of (P279) on a model item.
export const WIKIDATA_CLASSES = {
  Q192152: ["suv"],
  Q215601: ["pickup"],
  Q193468: ["van", "microbus"],
  Q357884: ["van"],
  Q223189: ["automobile", "van"],
  Q946479: ["microbus", "midibus"],
  Q1245737: ["midibus"],
  Q5638: ["bus", "midibus"],
  Q43193: ["pickup", "van", "light_truck", "heavy_truck", "tractor_unit"],
  Q5969132: ["light_truck"],
  Q2666883: ["van", "pickup", "light_truck"],
  Q1936841: ["tractor_unit"],
  Q59569: ["tractor_unit"],
  Q193234: ["motorcycle", "moped"],
  Q201783: ["moped"],
  Q210988: ["quad"],
  Q2079858: ["quad"],
  Q39495: ["special_equipment"],
  Q107196572: ["special_equipment"],
  Q182661: ["special_equipment"],
  Q913743: ["special_equipment"],
  Q217416: ["special_equipment"],
  Q131677: ["special_equipment"],
  Q217694: ["special_equipment"],
  Q59720: ["other"],
};
