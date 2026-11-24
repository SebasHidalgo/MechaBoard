export const brand = {
  name: "Llave",
  tagline: "Menos llamadas de “¿ya está mi carro?”, más carros que vuelven.",
  // Data controller under Ley 8968, and the public contact.
  controller: { name: "Guillermo Hidalgo", id: "1-1919-0016" },
  email: "sebas.hidalgo2004@gmail.com",
  whatsapp: { display: "8559-0193", wa: "50685590193" },
} as const;

export const waLink = `https://wa.me/${brand.whatsapp.wa}`;
