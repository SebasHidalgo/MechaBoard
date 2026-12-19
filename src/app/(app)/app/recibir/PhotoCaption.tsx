"use client";

import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { CAPTION_MAX, PHOTO_MESSAGES } from "@/lib/photos";

/** An extra photo's caption (F2-I2): required, at most CAPTION_MAX characters; its problem shows at the field. */
export function PhotoCaption({
  id,
  value,
  onValue,
  missing,
  onEnter,
  placeholder,
  ref,
}: {
  id: string;
  value: string;
  onValue: (value: string) => void;
  missing: boolean;
  onEnter?: () => void;
  placeholder: string;
  ref?: React.Ref<HTMLInputElement>;
}) {
  const error = `${id}-error`;
  return (
    <div className="grid flex-1 gap-1.5">
      <label htmlFor={id} className="text-app-label font-bold">
        Qué muestra
      </label>
      <Input
        ref={ref}
        id={id}
        autoComplete="off"
        maxLength={CAPTION_MAX}
        value={value}
        onChange={(e) => onValue(e.currentTarget.value)}
        // Enter here adds the photo, never the step's «Seguir».
        onKeyDown={(e) => {
          if (!onEnter || e.key !== "Enter" || e.nativeEvent.isComposing)
            return;
          e.preventDefault();
          onEnter();
        }}
        placeholder={placeholder}
        aria-invalid={missing || undefined}
        aria-describedby={missing ? error : undefined}
      />
      {missing && <FieldError id={error}>{PHOTO_MESSAGES.leyenda}</FieldError>}
    </div>
  );
}
