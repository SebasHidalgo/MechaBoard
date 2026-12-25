"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

// A form's button, held while its form waits for its answer.
export function FormButton(
  props: Omit<ComponentProps<typeof Button>, "asChild" | "pending" | "type">,
) {
  const { pending } = useFormStatus();
  return <Button type="submit" pending={pending} {...props} />;
}
