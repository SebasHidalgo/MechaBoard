"use client";

import { createContext, use, useId, type ComponentProps } from "react";

const TitleId = createContext<string | undefined>(undefined);

// A region named by its title (docs/design-system.md, "Ids"): the id is the page's own, since pages kept hidden repeat the same sections. An `id` given is a section link's target.
export function Region({
  as: Tag = "section",
  ...props
}: ComponentProps<"section"> & { as?: "section" | "aside" }) {
  const title = useId();
  return (
    <TitleId value={title}>
      <Tag aria-labelledby={title} {...props} />
    </TitleId>
  );
}

export function RegionTitle({
  as: Tag = "h2",
  ...props
}: ComponentProps<"h2"> & { as?: "h1" | "h2" | "h3" }) {
  return <Tag id={use(TitleId)} {...props} />;
}

/** The region's list, named by the same title, or by its own `aria-label`. */
export function RegionList(props: ComponentProps<"ul">) {
  const title = use(TitleId);
  return (
    <ul aria-labelledby={props["aria-label"] ? undefined : title} {...props} />
  );
}
