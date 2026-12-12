import { LIMITS } from "@/lib/customers";
import type { CustomerValues } from "./CustomerForm";

export const EMPTY: CustomerValues = {
  kind: "person",
  name: "",
  phone: "",
  hasWhatsapp: "",
  email: "",
  idType: "",
  idNumber: "",
  companyId: "",
  contactName: "",
  contactPhone: "",
  notes: "",
};

/** What a search did not find starts the form: digits are a phone, anything else a name. */
export function fromSearch(typed: string): CustomerValues {
  const t = typed.trim().slice(0, LIMITS.name);
  if (!t) return EMPTY;
  return /^[+\d\s().-]+$/.test(t) && /\d{3}/.test(t.replace(/\D/g, ""))
    ? { ...EMPTY, phone: t }
    : { ...EMPTY, name: t };
}
