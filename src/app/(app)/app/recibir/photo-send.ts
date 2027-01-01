import {
  fitWithin,
  PHOTO_BYTES_MAX,
  PHOTO_QUALITY,
  PHOTO_SIDE,
  type PhotoProblem,
  type PhotoSlot,
  THUMB_QUALITY,
  THUMB_SIDE,
} from "@/lib/photos";
import { reached } from "@/lib/stale-action";

// A photo from the phone to the photo's route (docs/f2.md, R9): shrunk and re-encoded here, which drops its location; one at a time each, with its progress.

const PHOTO_ROUTE = "/app/recibir/foto";

export type SentPhoto = {
  id: string;
  slot: PhotoSlot;
  zone: string | null;
  caption: string | null;
  thumbUrl: string | null;
};
export type Sending = {
  key: string;
  // The photo's own id, the same on every retry: a send whose answer was lost is found recorded, never twice.
  id: string;
  receptionId: string;
  slot: PhotoSlot;
  zone: string | null;
  caption: string | null;
  unmark?: boolean;
  // The photo the slot showed when this one was taken: another one there later means another phone's came after.
  replaces?: string | null;
  // From 0 to 1, while it travels.
  progress: number;
  failed: PhotoProblem | null;
  // The thumbnail, shown while it travels and after.
  preview: string | null;
  done: SentPhoto | null;
  blobs: { photo: Blob; thumb: Blob } | null;
};

// Kept outside the step's fields: a redraw (a live update, a save) never loses a photo on its way.
let items: Sending[] = [];
const listeners = new Set<() => void>();
const emit = () => {
  items = [...items];
  for (const l of listeners) l();
};
const update = (key: string, change: Partial<Sending>) => {
  items = items.map((i) => (i.key === key ? { ...i, ...change } : i));
  emit();
};
export const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const snapshot = () => items;
const NONE: Sending[] = [];
export const serverSnapshot = () => NONE;

/** Takes a photo off the list: sent and shown by the page, or given up. */
export function forget(keys: string[]) {
  const gone = items.filter((i) => keys.includes(i.key));
  if (!gone.length) return;
  for (const g of gone) if (g.preview) URL.revokeObjectURL(g.preview);
  items = items.filter((i) => !keys.includes(i.key));
  emit();
}

type Source = { draw: CanvasImageSource; width: number; height: number };
// The image upright as taken; HEIC too where the browser reads it (Safari).
async function decoded(file: Blob): Promise<Source & { done: () => void }> {
  try {
    const b = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { draw: b, width: b.width, height: b.height, done: () => b.close() };
  } catch {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
    return {
      draw: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      done: () => URL.revokeObjectURL(url),
    };
  }
}

function encoded(src: Source, side: number, quality: number) {
  const size = fitWithin(src.width, src.height, side);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const g = canvas.getContext("2d");
  if (!g) return Promise.reject(new Error("no canvas"));
  g.drawImage(src.draw, 0, 0, size.width, size.height);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("no blob"))),
      "image/jpeg",
      quality,
    ),
  );
}

/** The photo at 1600 px and its thumbnail at 400, as new JPEGs: nothing of the file's metadata travels. */
async function shrink(file: Blob) {
  const src = await decoded(file);
  try {
    let photo = await encoded(src, PHOTO_SIDE, PHOTO_QUALITY);
    if (photo.size > PHOTO_BYTES_MAX)
      photo = await encoded(src, PHOTO_SIDE, 0.6);
    const thumb = await encoded(src, THUMB_SIDE, THUMB_QUALITY);
    return { photo, thumb };
  } finally {
    src.done();
  }
}

const answerOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

// One request a photo, its progress heard: a phone's photo shrunk is far under the 4.5 MB a request may carry.
function post(item: Sending, shopId: string) {
  const form = new FormData();
  form.set("shopId", shopId);
  form.set("id", item.id);
  form.set("receptionId", item.receptionId);
  form.set("slot", item.slot);
  if (item.zone) form.set("zone", item.zone);
  if (item.caption) form.set("caption", item.caption);
  if (item.unmark) form.set("unmark", "1");
  form.set("photo", item.blobs!.photo, "foto.jpg");
  form.set("thumb", item.blobs!.thumb, "miniatura.jpg");
  return new Promise<{ status: number; body: unknown }>((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", PHOTO_ROUTE);
    x.timeout = 90_000;
    x.upload.onprogress = (e) => {
      if (e.lengthComputable)
        update(item.key, { progress: e.loaded / e.total });
    };
    x.onload = () =>
      // Sent elsewhere: the proxy took a send without a session to the sign-in.
      new URL(x.responseURL).pathname === PHOTO_ROUTE
        ? resolve({ status: x.status, body: answerOf(x.responseText) })
        : resolve({ status: 401, body: null });
    x.onerror =
      x.ontimeout =
      x.onabort =
        () => resolve({ status: 0, body: null });
    x.send(form);
  });
}

async function deliver(key: string, shopId: string, onSent: () => void) {
  const item = items.find((i) => i.key === key);
  if (!item?.blobs) return;
  update(key, { progress: 0, failed: null });
  const { status, body } = await post(item, shopId);
  if (status) reached();
  const answer = body as
    | { ok: true; photo: SentPhoto }
    | { ok: false; problem: PhotoProblem }
    | null;
  if (status === 200 && answer?.ok) {
    update(key, { progress: 1, done: answer.photo, blobs: null });
    onSent();
    return;
  }
  update(key, {
    failed:
      status === 401
        ? "sesion"
        : answer && !answer.ok && status < 500
          ? answer.problem
          : "red",
  });
}

let counter = 0;
/** A photo taken for a slot (a damage's zone, an extra's caption): shrunk, then sent; a failure stays on the list with why. */
export async function take(
  file: File,
  to: Pick<
    Sending,
    "receptionId" | "slot" | "zone" | "caption" | "unmark" | "replaces"
  >,
  shopId: string,
  onSent: () => void,
) {
  // A slot holds one photo on its way: a new one takes the place of one that failed.
  if (to.slot !== "extra")
    forget(
      items
        .filter(
          (i) =>
            i.receptionId === to.receptionId &&
            i.slot === to.slot &&
            i.zone === to.zone &&
            !i.done,
        )
        .map((i) => i.key),
    );
  counter += 1;
  const key = `${Date.now()}-${counter}`;
  items = [
    ...items,
    {
      ...to,
      key,
      id: crypto.randomUUID(),
      progress: 0,
      failed: null,
      preview: null,
      done: null,
      blobs: null,
    },
  ];
  emit();
  try {
    const blobs = await shrink(file);
    update(key, { blobs, preview: URL.createObjectURL(blobs.thumb) });
  } catch {
    update(key, { failed: "archivo" });
    return;
  }
  await deliver(key, shopId, onSent);
}

/** «Reintentar»: the same photo, already shrunk, sent again. */
export const retry = (key: string, shopId: string, onSent: () => void) =>
  deliver(key, shopId, onSent);

/** Whether a photo is still on its way, for the leave prompt. */
export const travelling = (list: Sending[]) =>
  list.some((i) => !i.done && !i.failed);
