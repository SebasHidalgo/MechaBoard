import { Suspense } from "react";
import { Toaster } from "@/components/ui/toast";
import { Flash } from "./Flash";

// Toasts at the top: actions sit at the bottom, by the thumb (docs/design-system.md).
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="surface-app min-h-svh">
      {children}
      <Suspense>
        <Flash />
      </Suspense>
      <Toaster />
    </div>
  );
}
