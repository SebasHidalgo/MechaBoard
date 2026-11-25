// Pieces shared by the server-rendered board and the chooser's client keys.

export function Peg({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="flex flex-col items-center">
      <span className="display-plate numeric text-app-meta leading-none text-ink-muted">
        {String(n).padStart(2, "0")}
      </span>
      <span className="mt-1 h-1.5 w-5 rounded-full bg-ink" />
    </span>
  );
}

export function KeySvg() {
  return (
    <svg
      viewBox="0 0 40 84"
      aria-hidden="true"
      className="-mt-0.5 h-12 w-6 shrink-0 text-ink lg:h-20 lg:w-10"
    >
      <circle
        cx="20"
        cy="9"
        r="7"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
      />
      <rect x="6" y="18" width="28" height="24" rx="7" fill="currentColor" />
      <rect
        x="12"
        y="25"
        width="16"
        height="4"
        rx="2"
        className="fill-surface-sunken"
      />
      <circle cx="20" cy="35" r="2" className="fill-surface-sunken" />
      <path
        d="M16 42h8v28l-4 6-4-6v-4h4v-4h-4v-4h5v-4h-5z"
        fill="currentColor"
      />
    </svg>
  );
}
