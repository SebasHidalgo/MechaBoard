import { LIMITS } from "@/lib/customers";
import { idNumberKey, phoneE164 } from "@/lib/normalize";
import type { CustomerValues } from "./CustomerForm";

export const EMPTY: CustomerValues = {
  kind: "person",
  name: "",
  phone: "",
  landlineWhatsapp: "",
  email: "",
  idType: "",
  idNumber: "",
  companyId: "",
  contactName: "",
  contactPhone: "",
  notes: "",
};

/** What a search did not find starts the form, in the one field it clearly is; otherwise empty. */
export function fromSearch(typed: string): CustomerValues {
  const t = typed.trim().slice(0, LIMITS.name);
  if (!t) return EMPTY;
  if (!/\d/.test(t)) return /\p{L}/u.test(t) ? { ...EMPTY, name: t } : EMPTY;
  if (!/^[+\d\s().-]+$/.test(t)) return EMPTY;
  if (phoneE164(t)) return { ...EMPTY, phone: t };
  if (idNumberKey("cedula_fisica", t))
    return { ...EMPTY, idType: "cedula_fisica", idNumber: t };
  if (idNumberKey("cedula_juridica", t)?.startsWith("3"))
    return { ...EMPTY, kind: "company", companyId: t };
  if (idNumberKey("dimex", t))
    return { ...EMPTY, idType: "dimex", idNumber: t };
  return EMPTY;
}
