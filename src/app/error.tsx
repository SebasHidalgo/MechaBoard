"use client";

import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { StrayFrame } from "@/components/ui/stray-frame";
import { ERROR_COPY, ESCALATE_DIGEST } from "@/lib/error-copy";

// Shows Next's digest (the code in the server's log line), never the error itself.
export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // Only /dev/error-global throws this: it goes on to global-error, as a failing root layout would.
  if (error.digest === ESCALATE_DIGEST) throw error;
  useEffect(() => {
    console.error(
      JSON.stringify({ event: "page.error", digest: error.digest ?? null }),
    );
    // One with a digest was the server's, and the server reported it: only the browser's own here.
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  return (
    <StrayFrame>
      <article className="relative w-full max-w-md rounded-panel border-3 border-danger bg-surface-raised px-5 pt-12 pb-6 sm:px-7">
        <span
          aria-hidden="true"
          className="absolute top-3 left-1/2 size-4 -translate-x-1/2 rounded-full border-3 border-danger bg-surface"
        />
        <h1 className="font-display text-app-hero font-black tracking-tight text-balance font-stretch-88%">
          {ERROR_COPY.title}
        </h1>
        <p className="mt-3 text-ink-muted">{ERROR_COPY.lead(!!error.digest)}</p>
        {error.digest && (
          <p className="mt-3 text-app-label font-semibold">
            {ERROR_COPY.code} <span className="numeric">{error.digest}</span>
          </p>
        )}
        <div className="mt-6 grid gap-2">
          <Button type="button" size="lg" onClick={retry}>
            {ERROR_COPY.retry}
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/">{ERROR_COPY.home}</Link>
          </Button>
        </div>
      </article>
    </StrayFrame>
  );
}
