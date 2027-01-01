export const brand = {
  name: "MechaBoard",
  tagline:
    "Menos llamadas de “¿ya está mi carro?”: el aviso al cliente sale con un toque.",
  // Data controller under Ley 8968, and the public contact.
  controller: { name: "Guillermo Hidalgo", firstName: "Guillermo" },
  email: "contacto@mechaboard.com",
  whatsapp: { display: "8559-0193", wa: "50685590193" },
} as const;

// Test change from the cloud: this line never reaches main.
export const waLink = `https://wa.me/${brand.whatsapp.wa}`;
