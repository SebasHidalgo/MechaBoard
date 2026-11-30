import { Suspense } from "react";
import { Toaster } from "@/components/ui/sonner";
import { Notice } from "./Notice";

// Toasts at the top: actions sit at the bottom, by the thumb (docs/design-system.md).
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="surface-app min-h-svh">
      {children}
      <Suspense>
        <Notice />
      </Suspense>
      <Toaster offset={{ top: "0.5rem" }} mobileOffset={{ top: "0.5rem" }} />
    </div>
  );
}
