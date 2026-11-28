"use client";

import {
  CircleAlertIcon,
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

// Toasts read as shop tickets: ink border, square corners, icon carries the state. At the top at
// every width, so none covers a primary action (docs/design-system.md).
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="top-center"
      icons={{
        success: <CircleCheckIcon className="size-5 text-success" />,
        info: <InfoIcon className="size-5" />,
        warning: <TriangleAlertIcon className="size-5" />,
        error: <CircleAlertIcon className="size-5 text-danger" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-full items-start gap-3 rounded-control border-2 border-border-strong bg-surface-raised p-4 font-sans text-app-body text-ink shadow-lifted",
          title: "font-bold",
          description: "text-app-label text-ink-muted",
          actionButton:
            "ml-auto min-h-tap shrink-0 cursor-pointer self-center rounded-control border-2 border-border-strong bg-primary px-3 font-bold whitespace-nowrap text-primary-foreground",
          cancelButton:
            "min-h-tap shrink-0 cursor-pointer self-center rounded-control border-2 border-border-strong bg-surface-raised px-3 font-bold whitespace-nowrap",
          warning: "bg-warning text-warning-ink",
          error: "border-danger",
        },
      }}
      style={{ zIndex: "var(--z-index-toast)" }}
      {...props}
    />
  );
}

export { Toaster };
