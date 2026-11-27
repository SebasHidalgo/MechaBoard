"use client";

import { RotateCw } from "lucide-react";
import { Button } from "./button";

// Next to a form's alert when the page is from an older version: only a reload helps.
export function StaleReload() {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => window.location.reload()}
    >
      <RotateCw aria-hidden="true" strokeWidth={2.5} />
      Recargar
    </Button>
  );
}
