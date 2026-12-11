import { roleName } from "@/shared/roles";

// The customer form's side note (docs/f2.md, R1 to R3 and R12).
export const HOW = [
  "Busque primero en Clientes: si ya está, use ese cliente en vez de agregarlo otra vez.",
  "Un teléfono o una identificación que ya tiene otro cliente no se repite: le decimos quién lo tiene.",
  "Una empresa lleva su cédula jurídica y puede tener una persona de contacto.",
  `La identificación completa la ven ${roleName("owner")} y ${roleName("admin")}; ${roleName("reception")}, solo el final, nunca más de 4 caracteres.`,
];
