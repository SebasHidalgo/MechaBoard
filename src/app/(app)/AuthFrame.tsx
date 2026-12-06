import { Wordmark } from "@/components/ui/wordmark";
import { brand } from "@/lib/brand";
import { AuthScene, type Scene } from "./AuthScene";

// Sign-in and first-run screens: the shop's answer on an ink panel (AuthScene.tsx) and the form on a white card.
export function AuthFrame({
  scene,
  title,
  lead,
  children,
}: {
  scene: Scene;
  title: string;
  lead?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      data-auth-frame
      className="grid min-h-svh grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] bg-surface lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-1"
    >
      <header className="surface-inverse flex flex-col lg:sticky lg:top-0 lg:h-svh">
        <div className="flex h-16 items-center px-5 sm:px-8 lg:h-auto lg:px-12 lg:pt-10 xl:px-16">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- leaving a person's pages loads a new document (docs/tenancy.md) */}
          <a href="/" className="inline-flex min-h-tap items-center">
            <Wordmark className="text-[1.75rem] text-ink-inverse lg:text-[2.25rem]" />
          </a>
          {scene.step === "crear" && scene.name.trim() && (
            <span
              aria-hidden="true"
              className="ml-auto min-w-0 truncate pl-4 font-display text-[1.375rem] font-bold text-ink-inverse lg:hidden"
            >
              {scene.name.trim()}
            </span>
          )}
        </div>
        <div
          aria-hidden="true"
          className="hidden flex-1 flex-col justify-center px-12 lg:flex xl:px-16"
        >
          <AuthScene scene={scene} />
        </div>
        <p
          aria-hidden="true"
          className="hidden max-w-md px-12 pb-12 font-display text-[1.75rem] leading-[1.05] font-bold text-balance text-ink-inverse lg:block xl:px-16"
        >
          {brand.tagline}
        </p>
      </header>
      <main className="flex flex-col px-4 pt-6 pb-12 sm:px-8 sm:pt-10 lg:justify-center lg:px-12 lg:py-16">
        <article className="mx-auto w-full max-w-[29rem] rounded-panel border-2 border-border-strong bg-surface-raised px-5 pt-7 pb-6 sm:px-9 sm:pt-10 sm:pb-9">
          <h1 className="font-display text-app-hero font-extrabold text-balance">
            {title}
          </h1>
          {lead && (
            <div className="mt-3 text-app-field text-pretty text-ink-muted">
              {lead}
            </div>
          )}
          <div className="mt-7">{children}</div>
        </article>
      </main>
    </div>
  );
}
