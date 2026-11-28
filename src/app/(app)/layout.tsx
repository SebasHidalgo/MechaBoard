import { Suspense } from "react";
import { Toaster } from "@/components/ui/sonner";
import { Notice } from "./Notice";

// Sign-in, onboarding and the app: the light, dense app surface (docs/design-system.md).
// Every action's feedback arrives as a toast here, at the top, over the sticky header: forms, sheets
// and the phone's bar keep their actions at the bottom, where the thumb is.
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
