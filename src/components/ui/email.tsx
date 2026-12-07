import { Fragment, type ReactNode } from "react";

// An address that wraps before its "@", a dot or a "+"; inside a part only when nothing else fits.
export function Email({ address }: { address: string }) {
  return (
    <span className="wrap-anywhere">
      {address.split(/(?=[@.+])/).map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </span>
  );
}

const ADDRESS = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;

/** A sentence with each address in it as an `Email`; anything but a string as it is. */
export function withEmails(text: ReactNode): ReactNode {
  if (typeof text !== "string") return text;
  const parts = text.split(new RegExp(`(${ADDRESS.source})`));
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 ? <Email key={i} address={part} /> : part,
  );
}
