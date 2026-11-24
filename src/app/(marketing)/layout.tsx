import { GlProbe } from "@/features/brake-story/GlProbe";
import "@/features/landing/landing.css";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="landing min-h-svh bg-surface font-sans text-ink antialiased">
      <GlProbe />
      {children}
    </div>
  );
}
