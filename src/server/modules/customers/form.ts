import "server-only";
import { ZodError } from "zod";
import {
  CustomerErasedError,
  DuplicateCustomerError,
  IdCheckLimitError,
} from "@/server/db";
import type { Existing } from "@/shared/result";
import { createCustomer, updateCustomer } from "./customers";
import { NotFoundError } from "./errors";
import { idProblems, type CustomerEditInput } from "./schemas";
import { ID_TYPES } from "@/lib/customers";
import { revisionOf } from "../revision";

// The customer form (F2-D) as the module's input, and its refusals as codes (src/lib/customer-form.ts).

type Form = Record<string, string>;
type FormAnswer =
  | { ok: true; id: string }
  | { ok: false; codes: string[]; existing?: Existing };

const text = (v: string | undefined) => (v?.trim() ? v : null);

// A company's identification is its cédula jurídica (R3); a person's has its type. Reception leaves out the one it never saw.
function inputOf(f: Form) {
  const company = f.kind === "company";
  const keepsId = f.idKept === "1" && f.idChange !== "on";
  const id: Pick<CustomerEditInput, "idType" | "idNumber"> = keepsId
    ? {}
    : company
      ? {
          idType: text(f.companyId) ? "cedula_juridica" : null,
          idNumber: text(f.companyId),
        }
      : {
          idType: (text(f.idType) as CustomerEditInput["idType"]) ?? null,
          idNumber: text(f.idNumber),
        };
  return {
    keepsId,
    company,
    input: {
      kind: f.kind as CustomerEditInput["kind"],
      name: f.name ?? "",
      phone: f.phone ?? "",
      landlineWhatsapp: f.landlineWhatsapp === "on",
      email: text(f.email),
      contactName: company ? text(f.contactName) : null,
      contactPhone: company ? text(f.contactPhone) : null,
      notes: text(f.notes),
      ...id,
    },
  };
}

function codesOf(
  e: ZodError,
  {
    company,
    keepsId,
    idType,
    idNumber,
  }: {
    company: boolean;
    keepsId: boolean;
    idType: unknown;
    idNumber: string | null | undefined;
  },
) {
  const fields = e.issues.map((issue) => String(issue.path[0] ?? ""));
  const kind = company ? "company" : "person";
  if (!keepsId && (idType === null || ID_TYPES.includes(idType as never)))
    fields.push(...idProblems(kind, idType as never, idNumber).fields);
  const codes = fields.map((field) => {
    if (field === "idType" || field === "idNumber") {
      if (keepsId) return "idChange";
      if (company) return "companyId";
      if (field === "idType") return "idType.persona";
      return idType ? `idNumber.${String(idType)}` : "idType.falta";
    }
    return field === "landlineWhatsapp" ? "kind" : field;
  });
  return [...new Set(codes)];
}

/** Creates (no id) or saves the whole form; a refusal comes back as codes, at the fields they name. */
export async function saveCustomerForm(
  ctx: Parameters<typeof createCustomer>[0],
  customerId: string | null,
  form: Form,
): Promise<FormAnswer> {
  const { input, company, keepsId } = inputOf(form);
  try {
    if (customerId === null)
      return { ok: true, ...(await createCustomer(ctx, input)) };
    await updateCustomer(ctx, customerId, input, revisionOf(form.revision));
    return { ok: true, id: customerId };
  } catch (e) {
    if (e instanceof ZodError)
      return {
        ok: false,
        codes: codesOf(e, {
          company,
          keepsId,
          idType: input.idType,
          idNumber: input.idNumber,
        }),
      };
    if (e instanceof DuplicateCustomerError) {
      const field =
        e.field === "phone" ? "phone" : company ? "companyId" : "idNumber";
      return {
        ok: false,
        codes: [`${field}.repetido`],
        ...(e.existing && {
          existing: { field, id: e.existing.id, name: e.existing.name },
        }),
      };
    }
    if (e instanceof IdCheckLimitError)
      return {
        ok: false,
        codes: [company ? "companyId.limite" : "idNumber.limite"],
      };
    if (e instanceof NotFoundError)
      return { ok: false, codes: ["cliente.no-esta"] };
    if (e instanceof CustomerErasedError)
      return { ok: false, codes: ["cliente.borrado"] };
    throw e;
  }
}
