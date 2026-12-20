import { Toaster } from "@/components/ui/toast";
import { Flash } from "./Flash";

// Toasts at the top, actions by the thumb (docs/design-system.md); Flash drawn with the page, never streamed after it, so it shows with JavaScript off (docs/forms.md).
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="surface-app min-h-svh">
      {children}
      <Flash />
      <Toaster />
    </div>
  );
}
