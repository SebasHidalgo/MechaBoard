// An address as a link shows it, m•••@gmail.com: the same as the database's app.mask_email.
export function maskEmail(address: string) {
  const m = /^([^@])[^@]*(@[^@]+)$/u.exec(address.trim().toLowerCase());
  return m ? `${m[1]}•••${m[2]}` : "•••";
}
