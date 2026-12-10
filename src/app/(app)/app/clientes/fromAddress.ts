import "server-only";
import {
  codesFromAddress,
  customerFieldErrors,
  repeatedFromAddress,
} from "@/lib/customer-form";
import { customerById } from "@/server/modules/customers/customers";

// A refusal sent before the scripts, as its 303 left it in the address: codes, and who has a repeated value.
export async function refusalFromAddress(
  ctx: Parameters<typeof customerById>[0],
  params: { campos?: string | string[]; repetido?: string | string[] },
) {
  const one = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : undefined;
  const repeated = repeatedFromAddress(one(params.repetido));
  const codes = codesFromAddress(one(params.campos));
  if (repeated) {
    // The name only from this shop: an id from elsewhere names no one.
    const found = await customerById(ctx, repeated.id);
    if (found?.name)
      return {
        errors: customerFieldErrors([`${repeated.field}.repetido`], found),
        existing: { field: repeated.field, id: found.id, name: found.name },
      };
  }
  if (!codes.length) return null;
  return { errors: customerFieldErrors(codes), existing: null };
}
