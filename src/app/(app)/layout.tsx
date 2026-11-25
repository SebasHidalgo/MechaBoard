// Sign-in, onboarding and the app: the light, dense app surface (docs/design-system.md).
export default function AppLayout({ children }: LayoutProps<"/">) {
  return <div className="surface-app min-h-svh">{children}</div>;
}
