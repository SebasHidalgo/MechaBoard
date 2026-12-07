"use client";

import { WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { StrayCard, StrayFrame } from "@/components/ui/stray-frame";
import { ERROR_COPY, ERROR_TITLE, ESCALATE_DIGEST } from "@/lib/error-copy";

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
      <title>{ERROR_TITLE}</title>
      <StrayCard
        danger
        mark={<WarningOctagon weight="bold" className="size-20 md:size-24" />}
        title={ERROR_COPY.title}
        actions={
          <>
            <Button type="button" size="lg" onClick={retry}>
              {ERROR_COPY.retry}
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/">{ERROR_COPY.home}</Link>
            </Button>
          </>
        }
      >
        <p>{ERROR_COPY.lead(!!error.digest)}</p>
        {error.digest && (
          <p className="text-app-label font-semibold text-ink">
            {ERROR_COPY.code} <span className="numeric">{error.digest}</span>
          </p>
        )}
      </StrayCard>
    </StrayFrame>
  );
}
