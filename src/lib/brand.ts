export const brand = {
  name: "MechaBoard",
  tagline: "Menos llamadas de “¿ya está mi carro?”, más carros que vuelven.",
  // Data controller under Ley 8968, and the public contact.
  controller: { name: "Guillermo Hidalgo", firstName: "Guillermo" },
  email: "contacto@mechaboard.com",
  whatsapp: { display: "8559-0193", wa: "50685590193" },
} as const;

export const waLink = `https://wa.me/${brand.whatsapp.wa}`;
