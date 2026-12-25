"use client";

import { ArrowClockwise, Plus } from "@phosphor-icons/react/dist/ssr";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import { useFetchAgain } from "@/components/live/context";
import { PressButton } from "@/components/ui/press-button";
import { toast } from "@/components/ui/toast";
import { EXTRA_PHOTOS_MAX, PHOTO_MESSAGES } from "@/lib/photos";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import {
  forget,
  retry,
  serverSnapshot,
  snapshot,
  subscribe,
  take,
} from "./photo-send";
import { PhotoCaption } from "./PhotoCaption";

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
  const fetchAgain = useFetchAgain();
  const input = useRef<HTMLInputElement>(null);
  const [caption, setCaption] = useState("");
  const [captionMissing, setCaptionMissing] = useState(false);
  const captionField = useRef<HTMLInputElement>(null);
  const captionId = useId();
  const all = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const mine = all.filter(
    (i) => i.receptionId === receptionId && i.slot === "extra" && !i.done,
  );
  const failed = mine.find((i) => i.failed);
  const sending = mine.find((i) => !i.failed);
  const sent = () => {
    toast.success("Se agregó la foto.");
    fetchAgain();
  };
  // What it shows first: the photo is asked for only with its caption (F2-I2).
  const add = () => {
    if (sending) return;
    if (!caption.trim()) {
      setCaptionMissing(true);
      captionField.current?.focus();
      return;
    }
    input.current?.click();
  };
  if (extras >= EXTRA_PHOTOS_MAX)
    return (
      <p className="text-app-label text-ink-muted">
        Ya tiene {EXTRA_PHOTOS_MAX} fotos más: no caben otras.
      </p>
    );
  // Before the scripts, the form's room is kept under the note: their arrival moves nothing below (F2-J4).
  return (
    <div className="grid">
      {!live && (
        <p className="text-app-label text-ink-muted [grid-area:1/1]">
          Para agregar una foto, esta página necesita JavaScript: la achica y le
          quita la ubicación en el teléfono antes de enviarla.
        </p>
      )}
      <div className={cn("grid gap-3 [grid-area:1/1]", !live && "invisible")}>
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
                caption: caption.trim(),
              },
              shopId,
              () => {
                setCaption("");
                sent();
              },
            );
          }}
        />
        <div className="grid gap-2 sm:flex sm:items-start">
          <PhotoCaption
            ref={captionField}
            id={captionId}
            value={caption}
            onValue={(v) => {
              setCaption(v);
              if (v.trim()) setCaptionMissing(false);
            }}
            missing={captionMissing}
            onEnter={add}
            placeholder="Ej.: Rayón que no se vio al recibir"
          />
          <PressButton
            type="button"
            pending={!!sending}
            className={cn(button, "sm:mt-beside-field")}
            onClick={add}
          >
            <Plus aria-hidden="true" weight="bold" className="size-4.5" />
            Agregar una foto
          </PressButton>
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
    </div>
  );
}
