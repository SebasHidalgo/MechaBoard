// A Costa Rican-style plate: white field, ink frame, condensed lettering.
export function Plate({
  children,
  size = "md",
  digit,
}: {
  children: string;
  size?: "sm" | "md" | "lg" | "xl";
  digit?: boolean;
}) {
  const body = digit ? children.slice(0, -1) : children;
  return (
    <span className="lc-plate" data-size={size}>
      <span className="lc-plate-top">Costa Rica</span>
      <span className="lc-plate-num">
        {body}
        {digit && <span className="lc-plate-last">{children.slice(-1)}</span>}
      </span>
    </span>
  );
}
