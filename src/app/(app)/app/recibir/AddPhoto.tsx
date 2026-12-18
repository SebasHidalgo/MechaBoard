"use client";

import { ArrowClockwise, Plus } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { CAPTION_MAX, EXTRA_PHOTOS_MAX, PHOTO_MESSAGES } from "@/lib/photos";
import { useHydrated } from "@/lib/use-hydrated";
import {
  forget,
  retry,
  serverSnapshot,
  snapshot,
  subscribe,
  take,
} from "./photo-send";

const button =
  "inline-flex min-h-tap-lg cursor-pointer items-center justify-center gap-1.5 rounded-pill border-2 border-border-strong bg-surface-paper px-5 font-bold select-none hover:bg-surface focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken";

/** A correction's photo (F2-I): added to a received reception, never taking one the customer saw. */
export function AddPhoto({
  shopId,
  receptionId,
  extras,
}: {
  shopId: string;
  receptionId: string;
  extras: number;
}) {
  const live = useHydrated();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState("");
  const all = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const mine = all.filter(
    (i) => i.receptionId === receptionId && i.slot === "extra" && !i.done,
  );
  const failed = mine.find((i) => i.failed);
  const sending = mine.find((i) => !i.failed);
  const sent = () => {
    toast.success("Se agregó la foto.");
    router.refresh();
  };
  if (!live)
    return (
      <p className="text-app-label text-ink-muted">
        Para agregar una foto, esta página necesita JavaScript: la achica y le
        quita la ubicación en el teléfono antes de enviarla.
      </p>
    );
  if (extras >= EXTRA_PHOTOS_MAX)
    return (
      <p className="text-app-label text-ink-muted">
        Ya tiene {EXTRA_PHOTOS_MAX} fotos más: no caben otras.
      </p>
    );
  return (
    <div className="grid gap-3">
      <input
        ref={input}
        type="file"
        accept="image/*,.heic,.heif"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!file) return;
          if (failed) forget([failed.key]);
          void take(
            file,
            {
              receptionId,
              slot: "extra",
              zone: null,
              caption: caption.trim() || null,
            },
            shopId,
            () => {
              setCaption("");
              sent();
            },
          );
        }}
      />
      <div className="grid gap-2 sm:flex sm:items-end">
        <div className="grid flex-1 gap-1.5">
          <label htmlFor="foto-agregada" className="text-app-label font-bold">
            Qué muestra{" "}
            <span className="font-semibold text-ink-muted">(opcional)</span>
          </label>
          <Input
            id="foto-agregada"
            autoComplete="off"
            maxLength={CAPTION_MAX}
            value={caption}
            onChange={(e) => setCaption(e.currentTarget.value)}
            placeholder="Ej.: Rayón que no se vio al recibir"
          />
        </div>
        <button
          type="button"
          disabled={!!sending}
          className={button}
          onClick={() => input.current?.click()}
        >
          <Plus aria-hidden="true" weight="bold" className="size-4.5" />
          Agregar una foto
        </button>
      </div>
      {sending && (
        <progress
          max={100}
          value={Math.round(sending.progress * 100)}
          aria-label="Enviando la foto"
          className="h-2 w-full overflow-hidden rounded-pill [&::-moz-progress-bar]:bg-surface-inverse [&::-webkit-progress-bar]:bg-surface-sunken [&::-webkit-progress-value]:bg-surface-inverse"
        />
      )}
      {failed && (
        <div className="grid justify-items-start gap-2">
          <p role="alert" className="text-app-label font-semibold">
            {PHOTO_MESSAGES[failed.failed!]}
          </p>
          {failed.blobs && (
            <button
              type="button"
              className={button}
              onClick={() => void retry(failed.key, shopId, sent)}
            >
              <ArrowClockwise
                aria-hidden="true"
                weight="bold"
                className="size-4.5"
              />
              Reintentar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
