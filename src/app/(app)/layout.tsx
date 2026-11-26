import { Suspense } from "react";
import { Toaster } from "@/components/ui/sonner";
import { Notice } from "./Notice";

// Sign-in, onboarding and the app: the light, dense app surface (docs/design-system.md).
// Every action's feedback arrives as a toast here, above the phone's bottom bar.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="surface-app min-h-svh">
      {children}
      <Suspense>
        <Notice />
      </Suspense>
      <Toaster offset={{ bottom: "5rem" }} mobileOffset={{ bottom: "5rem" }} />
    </div>
  );
}
