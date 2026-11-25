import { brand } from "@/lib/brand";

// Sign-in, onboarding and the app: the light, dense app surface (docs/design-system.md).
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="surface-app flex min-h-svh flex-col">
      <div className="h-2 hazard" aria-hidden="true" />
      <header className="mx-auto flex w-full max-w-120 items-center px-4 pt-5">
        <span className="font-display text-app-title font-black tracking-tight">
          {brand.name}
        </span>
      </header>
      <main className="mx-auto w-full max-w-120 flex-1 px-4 pt-8 pb-12">
        {children}
      </main>
    </div>
  );
}
