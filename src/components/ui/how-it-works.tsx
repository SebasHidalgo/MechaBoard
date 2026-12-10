// A page's side note: a few numbered lines on how its one action works.
export function HowItWorks({ lines }: { lines: string[] }) {
  return (
    <aside
      aria-labelledby="how-title"
      className="grid gap-3 rounded-panel border-2 border-border-strong bg-surface-paper p-5"
    >
      <h2 id="how-title" className="font-display text-app-title font-extrabold">
        Así funciona
      </h2>
      <ol className="grid gap-3 text-app-label">
        {lines.map((line, i) => (
          <li key={line} className="grid grid-cols-[1.75rem_1fr] gap-2">
            <span
              aria-hidden="true"
              className="grid size-7 place-items-center rounded-pill border-2 border-border-strong bg-surface-raised numeric font-bold"
            >
              {i + 1}
            </span>
            <span className="pt-0.5">{line}</span>
          </li>
        ))}
      </ol>
    </aside>
  );
}
