"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { ERROR_COPY } from "@/lib/error-copy";
import { color } from "@/lib/tokens";

// Nothing from the root layout (any of it may be what failed): token-mirror styles, system fonts.
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  // As error.tsx: a digest means the server already reported it.
  useEffect(() => {
    if (!error.digest) Sentry.captureException(error);
  }, [error]);
  const button = {
    minHeight: "3rem",
    padding: "0 1.25rem",
    border: `3px solid ${color.ink}`,
    borderRadius: "0.75rem",
    font: "inherit",
    fontWeight: 700,
    cursor: "pointer",
  } as const;
  return (
    <html lang="es-CR">
      <head>
        <title>{ERROR_COPY.title}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100svh",
          display: "grid",
          placeItems: "center",
          padding: "2.5rem 1rem",
          boxSizing: "border-box",
          background: color.surface,
          color: color.ink,
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
          lineHeight: 1.5,
        }}
      >
        <main
          style={{
            width: "100%",
            maxWidth: "28rem",
            background: color.surfaceRaised,
            border: `3px solid ${color.danger}`,
            borderRadius: "1rem",
            padding: "1.5rem",
            boxSizing: "border-box",
          }}
        >
          <p
            style={{
              margin: 0,
              color: color.danger,
              fontWeight: 700,
              fontSize: "0.8125rem",
              letterSpacing: "0.14em",
              textTransform: "uppercase",
            }}
          >
            {ERROR_COPY.eyebrow}
          </p>
          <h1
            style={{
              margin: "0.5rem 0 0",
              fontSize: "1.75rem",
              lineHeight: 1.15,
            }}
          >
            {ERROR_COPY.title}
          </h1>
          <p style={{ margin: "0.75rem 0 0", color: color.inkMuted }}>
            {ERROR_COPY.lead(!!error.digest)}
          </p>
          {error.digest && (
            <p style={{ margin: "0.75rem 0 0", fontWeight: 600 }}>
              {ERROR_COPY.code} <span>{error.digest}</span>
            </p>
          )}
          <div style={{ display: "grid", gap: "0.5rem", marginTop: "1.5rem" }}>
            <button
              type="button"
              onClick={retry}
              style={{ ...button, background: color.accent, color: color.ink }}
            >
              {ERROR_COPY.retry}
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                ...button,
                background: color.surfaceRaised,
                color: color.ink,
              }}
            >
              {ERROR_COPY.reload}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
