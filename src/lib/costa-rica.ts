// Costa Rica's 7 provinces and 84 cantons with their official codes (province digit + canton
// number, as in the INEC/Registro Civil division). Shops store the canton code.

export const PROVINCES = [
  { code: "1", name: "San José" },
  { code: "2", name: "Alajuela" },
  { code: "3", name: "Cartago" },
  { code: "4", name: "Heredia" },
  { code: "5", name: "Guanacaste" },
  { code: "6", name: "Puntarenas" },
  { code: "7", name: "Limón" },
] as const;

const BY_PROVINCE: Record<string, readonly string[]> = {
  "1": [
    "San José",
    "Escazú",
    "Desamparados",
    "Puriscal",
    "Tarrazú",
    "Aserrí",
    "Mora",
    "Goicoechea",
    "Santa Ana",
    "Alajuelita",
    "Vázquez de Coronado",
    "Acosta",
    "Tibás",
    "Moravia",
    "Montes de Oca",
    "Turrubares",
    "Dota",
    "Curridabat",
    "Pérez Zeledón",
    "León Cortés Castro",
  ],
  "2": [
    "Alajuela",
    "San Ramón",
    "Grecia",
    "San Mateo",
    "Atenas",
    "Naranjo",
    "Palmares",
    "Poás",
    "Orotina",
    "San Carlos",
    "Zarcero",
    "Sarchí",
    "Upala",
    "Los Chiles",
    "Guatuso",
    "Río Cuarto",
  ],
  "3": [
    "Cartago",
    "Paraíso",
    "La Unión",
    "Jiménez",
    "Turrialba",
    "Alvarado",
    "Oreamuno",
    "El Guarco",
  ],
  "4": [
    "Heredia",
    "Barva",
    "Santo Domingo",
    "Santa Bárbara",
    "San Rafael",
    "San Isidro",
    "Belén",
    "Flores",
    "San Pablo",
    "Sarapiquí",
  ],
  "5": [
    "Liberia",
    "Nicoya",
    "Santa Cruz",
    "Bagaces",
    "Carrillo",
    "Cañas",
    "Abangares",
    "Tilarán",
    "Nandayure",
    "La Cruz",
    "Hojancha",
  ],
  "6": [
    "Puntarenas",
    "Esparza",
    "Buenos Aires",
    "Montes de Oro",
    "Osa",
    "Quepos",
    "Golfito",
    "Coto Brus",
    "Parrita",
    "Corredores",
    "Garabito",
    "Monteverde",
    "Puerto Jiménez",
  ],
  "7": ["Limón", "Pococí", "Siquirres", "Talamanca", "Matina", "Guácimo"],
};

type Canton = { code: string; name: string; province: string };

export const CANTONS: Canton[] = Object.entries(BY_PROVINCE).flatMap(
  ([province, names]) =>
    names.map((name, i) => ({
      code: `${province}${String(i + 1).padStart(2, "0")}`,
      name,
      province,
    })),
);

const byCode = new Map(CANTONS.map((c) => [c.code, c]));

export const isCantonCode = (code: string) => byCode.has(code);

// "Desamparados, San José"; an unknown code is shown as it is.
export function cantonLabel(code: string) {
  const c = byCode.get(code);
  if (!c) return code;
  const p = PROVINCES.find((x) => x.code === c.province)!;
  return `${c.name}, ${p.name}`;
}
