/** No contact or project in it: a plain name (docs/f2.md, "The catalog"). */
export const AGENT = "vehicle-catalog-build/1.0 (node fetch)";
/** Where Wikidata's answers by exact label are kept (tools/catalog/search.mjs). */
export const LABELS = "data.local/catalog/wikidata/labels";

/** A make's other names in each source, by its id: only the ones that are the same maker; vPIC's may go on («Hisun Motors Corp.,USA»). @type {Record<string, { vpic?: string[], wikidata?: string[] }>} */
export const ALSO = {
  bajaj: { vpic: ["Bajaj Auto"] },
  caterpillar: { wikidata: ["Caterpillar Corporation"] },
  "golden-dragon": { wikidata: ["Xiamen Golden Dragon Bus"] },
  hisun: { vpic: ["Hisun Motors"] },
  hino: { wikidata: ["Hino Motors, Ltd."] },
  jac: { wikidata: ["JAC Motors", "Anhui Jianghuai Automobile"] },
  jmc: { wikidata: ["Jiangling Motors", "Jiangling Motors Corporation"] },
  "king-long": { wikidata: ["King Long United Automotive Industry"] },
  komatsu: { wikidata: ["Komatsu Limited", "Komatsu Ltd."] },
  kubota: { wikidata: ["Kubota Corporation"] },
  lifan: { vpic: ["Lifan Industry"] },
  "mv-agusta": { vpic: ["MV Agusta Motor"] },
  "new-holland": { wikidata: ["New Holland Agriculture"] },
  "royal-enfield": { vpic: ["Royal Enfield Highway Motorcycle"] },
  sany: {
    vpic: ["Sany Heavy Industry"],
    wikidata: ["Sany Heavy Industry"],
  },
  sinotruk: {
    wikidata: ["China National Heavy Duty Truck Group", "Sinotruk (Hong Kong)"],
  },
  sterling: { vpic: ["Sterling Truck"], wikidata: ["Sterling Trucks"] },
  "thomas-built": { wikidata: ["Thomas Built Buses"], vpic: ["Thomas"] },
  um: {
    vpic: ["UM Motorcycles"],
    wikidata: ["UM Motorcycles", "United Motors"],
  },
  volvo: { vpic: ["Volvo Truck"], wikidata: ["Volvo Buses", "Volvo Trucks"] },
  zontes: { wikidata: ["Guangdong Tayo Motorcycle Technology"] },
};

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
