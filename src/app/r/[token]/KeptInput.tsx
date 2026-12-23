"use client";

import { useCallback, useState } from "react";
import { Input } from "@/components/ui/input";

// React empties a form after its action: what these held comes back as the person left it, typed or ticked before the scripts ran too (F2-J5, F2-K).

/** «Recordar este dispositivo»'s box. */
export function RememberBox({
  checked,
  ...box
}: Omit<React.ComponentProps<"input">, "type" | "defaultChecked"> & {
  checked: boolean;
}) {
  const [on, setOn] = useState(checked);
  const adopt = useCallback((input: HTMLInputElement | null) => {
    if (input) setOn(input.checked);
  }, []);
  return (
    <input
      {...box}
      ref={adopt}
      type="checkbox"
      defaultChecked={on}
      onChange={(e) => setOn(e.currentTarget.checked)}
    />
  );
}

/** «Su nombre completo»'s field. */
export function NameInput(
  field: Omit<React.ComponentProps<typeof Input>, "defaultValue">,
) {
  const [name, setName] = useState("");
  const adopt = useCallback((input: HTMLInputElement | null) => {
    if (input) setName(input.value);
  }, []);
  return (
    <Input
      {...field}
      ref={adopt}
      defaultValue={name}
      onChange={(e) => setName(e.currentTarget.value)}
    />
  );
}
