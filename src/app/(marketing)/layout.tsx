import { Toaster } from "@/components/ui/toast";
import { GlProbe } from "@/features/brake-story/GlProbe";
import { InPageLinks } from "@/features/landing/InPageLinks";
import "@/features/landing/landing.css";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="landing min-h-svh bg-surface font-sans text-ink antialiased">
      <GlProbe />
      <InPageLinks />
      {children}
      <Toaster />
    </div>
  );
}
