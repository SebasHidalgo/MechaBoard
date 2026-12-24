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
const storedName = z.string().trim().min(1).max(120);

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

// Creates the profile on the way to an invitation: a team link's hash, or none for one sent to the verified address.
export async function ensureProfile(
  profileId: string,
  name: string,
  roleForm: RoleForm | null,
  linkHash: string | null,
) {
  await insertProfile({
    id: profileId,
    name: storedName.parse(name),
    roleForm: roleFormSchema.parse(roleForm),
    linkHash,
  });
}

// Every sign-in; the stored address follows the verified one: email invitations find members by it.
export async function recordSignIn(
  user: { id: string; email?: string; name?: string },
  teamLink: string | null = null,
) {
  // Google's name makes a profile only on the way to a usable team link (usableTeamLink); anyone else keeps only an address (R2).
  const name = storedName.safeParse(user.name);
  if (name.success && teamLink && !(await profileExists(user.id)))
    await ensureProfile(user.id, name.data, null, teamLink);
  if (user.email) await setProfileEmail(user.id, normalizeEmail(user.email));
}

/** The person's own row only: name, phone and how their role reads, as the page showed them (`seen`, the row's revision). */
export async function updateProfile(
  profileId: string,
  input: z.input<typeof profileSchema>,
  seen: number,
) {
  await writeProfile(profileId, profileSchema.parse(input), seen);
}
