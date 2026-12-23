import "server-only";
import { z } from "zod";
import {
  type CustomerData,
  exportFiles,
  exportName,
  photoFiles,
} from "@/lib/customer-export";
import { type ShopContext, withShop } from "@/server/db";
import { logStep } from "@/server/log";
import { EXPORT_SECONDS, signedLinks } from "@/server/photos/storage";
import { zipStream } from "@/server/zip";
import { assertCan } from "@/shared/permissions";

// Storage signs this many paths a call.
const SIGNED_AT_ONCE = 100;
// Photos read ahead of the download, and how long one may take.
const READ_AHEAD = 4;
const PHOTO_MS = 30_000;

/** A photo's bytes, or null: refused, cut halfway or too slow. It never throws, so one photo never ends the download. */
async function bytesOf(url: string | undefined) {
  if (!url) return null;
  try {
    const answer = await fetch(url, { signal: AbortSignal.timeout(PHOTO_MS) });
    return answer.ok ? new Uint8Array(await answer.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** A customer's data, as a ZIP that streams (docs/f2.md, R16, F2-K, which lists what it leaves out): the owner's alone; null for one who is not there or was erased. */
export async function customerExport(ctx: ShopContext, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const found = await withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "exportCustomer" });
    const [row] = await db.$queryRaw<{ data: CustomerData | null }[]>`
      SELECT app.customer_export(${id}::uuid) AS data`;
    const shop = await db.shop.findUniqueOrThrow({
      where: { id: ctx.shopId },
      select: { name: true, phone: true },
    });
    return row.data && { data: row.data, shop };
  });
  if (!found) return null;
  const photos = photoFiles(found.data);
  // Signed as the person while the request is theirs: the download goes on after the answer starts.
  const links = new Map<string, string>();
  for (let i = 0; i < photos.length; i += SIGNED_AT_ONCE)
    for (const [path, url] of await signedLinks(
      photos.slice(i, i + SIGNED_AT_ONCE).map((p) => p.path),
      EXPORT_SECONDS,
      ctx,
    ))
      links.set(path, url);
  const at = new Date();
  async function* files() {
    const missing: string[] = [];
    const reading: ReturnType<typeof bytesOf>[] = [];
    for (const [i, p] of photos.entries()) {
      for (const ahead of photos.slice(i + reading.length, i + READ_AHEAD))
        reading.push(bytesOf(links.get(ahead.path)));
      const bytes = await reading.shift();
      if (bytes) yield { name: p.name, bytes };
      else missing.push(p.path);
    }
    if (missing.length)
      logStep("customer.export_photos_missing", { count: missing.length });
    const text = new TextEncoder();
    for (const f of exportFiles(found!.data, {
      shop: found!.shop,
      at,
      missing,
    }))
      yield { name: f.name, bytes: text.encode(f.text) };
  }
  return { name: exportName(at), body: zipStream(files()) };
}
