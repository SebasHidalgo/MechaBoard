export const brand = {
  name: "MechaBoard",
  tagline: "Menos llamadas de “¿ya está mi carro?”, más carros que vuelven.",
  // Production address: absolute URLs in metadata (Open Graph images). docs/deploy.md §7.5.
  url: "https://llave-three.vercel.app",
  // Data controller under Ley 8968, and the public contact.
  controller: { name: "Guillermo Hidalgo" },
  email: "sebas.hidalgo2004@gmail.com",
  whatsapp: { display: "8559-0193", wa: "50685590193" },
} as const;

export const waLink = `https://wa.me/${brand.whatsapp.wa}`;
