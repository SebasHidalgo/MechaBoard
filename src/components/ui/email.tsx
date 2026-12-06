import { Fragment } from "react";

// An address that wraps before its "@" or a dot, never inside a word.
export function Email({ address }: { address: string }) {
  return (
    <span className="break-words">
      {address.split(/(?=[@.])/).map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </span>
  );
}
