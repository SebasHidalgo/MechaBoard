import "server-only";
import { z } from "zod";
import {
  insertProfile,
  profileExists,
  setProfileEmail,
  writeProfile,
} from "@/server/db/identity";
import type { RoleForm } from "@/shared/roles";

export { profileOf } from "@/server/db/identity";

// A person's own profile, before or outside any shop: each function touches only their own row.

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

const roleFormSchema = z.enum(["masculine", "feminine"]).nullable();

// Costa Rican phone: 8 digits, landline or mobile, stored as 0000-0000.
export const phoneSchema = z
  .string()
  .transform((v) => v.replace(/[\s()-]/g, "").replace(/^\+?506(?=\d{8}$)/, ""))
  .pipe(z.string().regex(/^[2-8]\d{7}$/))
  .transform((v) => `${v.slice(0, 4)}-${v.slice(4)}`);

const profileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: phoneSchema.nullable(),
  roleForm: roleFormSchema,
});

// Creates the profile on first sign-in; never overwrites what the person already has.
export async function ensureProfile(
  profileId: string,
  name: string,
  roleForm: RoleForm | null = null,
  email: string | null = null,
) {
  await insertProfile({
    id: profileId,
    name: z.string().trim().min(1).max(120).parse(name),
    roleForm: roleFormSchema.parse(roleForm),
    email: email ? normalizeEmail(email) : null,
  });
}

// Every sign-in, with the code or with Google. Google gives the name, so its first sign-in creates
// the profile; the code's first one leaves that to the name step. Either way the stored address
// follows the account's verified one: an email invitation finds its members by it.
export async function recordSignIn(user: {
  id: string;
  email?: string;
  name?: string;
}) {
  if (user.name && !(await profileExists(user.id)))
    await ensureProfile(user.id, user.name, null, user.email ?? null);
  if (user.email) await setProfileEmail(user.id, normalizeEmail(user.email));
}

// The person's own row only: name, phone and how their role reads.
export async function updateProfile(
  profileId: string,
  input: z.input<typeof profileSchema>,
) {
  await writeProfile(profileId, profileSchema.parse(input));
}
