import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/server/auth/supabase";
import { logStep } from "@/server/log";

// The photos' private bucket (docs/f2.md, R9): the person's own session writes, signs and deletes, so Storage's policies ask the database; a customer's link signs with a key of its own (F2-J); the daily job's deletions take the server's key.

const PHOTO_BUCKET = "reception-photos";
/** A thumbnail's link lasts as long as a page is read; the full photo's only to open it. */
export const THUMB_SECONDS = 600;
export const PHOTO_SECONDS = 60;
/** A customer's whole export (F2-K) reads its photos one by one as it downloads. */
export const EXPORT_SECONDS = 3600;

/** Both files of a photo, as the person: Storage refuses a path their role may not write. */
export async function storePhoto(
  files: { path: string; bytes: Uint8Array }[],
): Promise<boolean> {
  const bucket = (await supabaseServer()).storage.from(PHOTO_BUCKET);
  for (const f of files) {
    const { error } = await bucket.upload(f.path, f.bytes, {
      contentType: "image/jpeg",
      upsert: false,
    });
    if (error) {
      logStep("photo.store_failed", { status: storageStatus(error) });
      return false;
    }
  }
  return true;
}

const storageStatus = (e: unknown) =>
  (e as { statusCode?: string; status?: number }).statusCode ??
  (e as { status?: number }).status;

// A link given again while more than half its life is left: a page drawn again keeps its images, and the browser fetches none twice.
const given = new Map<string, { url: string; until: number }>();
const GIVEN_MAX = 5000;

/** Short-lived links to files the person may read; a file they may not read gets none. The caller has read each photo's row as this person, and a link is given again only to them. */
export async function signedLinks(
  paths: string[],
  seconds: number,
  who: { profileId: string },
) {
  const links = new Map<string, string>();
  const now = Date.now();
  const keyOf = (p: string) => `${who.profileId}:${seconds}:${p}`;
  const missing = paths.filter((p) => {
    const g = given.get(keyOf(p));
    if (g && g.until - now > (seconds * 1000) / 2) links.set(p, g.url);
    return !links.has(p);
  });
  if (!missing.length) return links;
  const { data, error } = await (
    await supabaseServer()
  ).storage
    .from(PHOTO_BUCKET)
    .createSignedUrls(missing, seconds);
  if (error) {
    logStep("photo.sign_failed", { status: storageStatus(error) });
    return links;
  }
  if (given.size > GIVEN_MAX) given.clear();
  for (const d of data ?? [])
    if (d.path && d.signedUrl && !d.error) {
      links.set(d.path, d.signedUrl);
      given.set(keyOf(d.path), {
        url: d.signedUrl,
        until: now + seconds * 1000,
      });
    }
  return links;
}

/** Short-lived links for someone signed out through a customer's link (F2-J): Storage lets the key their counted try minted read that reception's photos for two minutes (app.link_file_allowed); the link's token never goes to Storage. */
export async function guestSignedLinks(
  paths: string[],
  seconds: number,
  key: string,
) {
  const links = new Map<string, string>();
  if (!paths.length) return links;
  const guest = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { "x-receipt-key": key } },
    },
  );
  const { data, error } = await guest.storage
    .from(PHOTO_BUCKET)
    .createSignedUrls(paths, seconds);
  if (error) {
    logStep("photo.guest_sign_failed", { status: storageStatus(error) });
    return links;
  }
  for (const d of data ?? [])
    if (d.path && d.signedUrl && !d.error) links.set(d.path, d.signedUrl);
  return links;
}

/** Deletes files as the person: Storage lets them delete only a file no photo names, that they took out or sent (app.photo_file_gone). Answers the ones it deleted. */
export async function dropFiles(paths: string[]): Promise<string[]> {
  const { data, error } = await (
    await supabaseServer()
  ).storage
    .from(PHOTO_BUCKET)
    .remove(paths);
  if (error) {
    logStep("photo.drop_failed", { status: storageStatus(error) });
    return [];
  }
  return (data ?? []).map((o) => o.name);
}

/** Whether this server holds the key that deletes files; without it (a local build) they wait in their queue. */
export const removesFiles = () => !!process.env.SUPABASE_SECRET_KEY;

/** Deletes files through Storage's API with the server's key. */
export async function removeFiles(paths: string[]) {
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  const { error } = await admin.storage.from(PHOTO_BUCKET).remove(paths);
  if (error)
    throw new Error(`Storage refused the deletion (${storageStatus(error)})`);
}
