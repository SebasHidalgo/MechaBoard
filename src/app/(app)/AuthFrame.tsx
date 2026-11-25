import { KeyBoard, type Scene } from "./board/KeyBoard";

// Sign-in and first-run screens: the shop's key board on top (phones) or on the left half, and
// the form on a key tag. The board changes with each step (board/KeyBoard.tsx).
export function AuthFrame({
  scene,
  eyebrow,
  title,
  lead,
  children,
}: {
  scene: Scene;
  eyebrow: string;
  title: string;
  lead?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-svh grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1fr)_minmax(0,36rem)] lg:grid-rows-1">
      <KeyBoard scene={scene} />
      <main className="relative flex flex-col px-4 pb-10 sm:px-8 lg:justify-center lg:py-16">
        <article className="relative mx-auto mt-5 w-full max-w-md rounded-panel border-3 border-border-strong bg-surface-raised px-5 pt-9 pb-6 sm:px-7">
          {/* The tag's punched hole. */}
          <span
            aria-hidden="true"
            className="absolute top-3 left-1/2 size-4 -translate-x-1/2 rounded-full border-3 border-border-strong bg-surface"
          />
          <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
            {eyebrow}
          </p>
          <h1 className="mt-2 font-display text-app-hero font-black tracking-tight text-balance font-stretch-88%">
            {title}
          </h1>
          {lead && <div className="mt-3 text-ink-muted">{lead}</div>}
          <div className="mt-6">{children}</div>
        </article>
      </main>
    </div>
  );
}
