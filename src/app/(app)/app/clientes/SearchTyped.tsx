"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";

// What a page's search box says now, searched or not yet, for the links that take it along (docs/forms.md, "Searches").
const Typed = createContext<RefObject<string> | null>(null);

export function SearchTyped({ children }: { children: ReactNode }) {
  const typed = useRef("");
  return <Typed value={typed}>{children}</Typed>;
}

export function useSaysTyped(value: string) {
  const typedRef = useContext(Typed);
  useEffect(() => {
    if (typedRef) typedRef.current = value.trim();
  }, [typedRef, value]);
}

/** A link whose address takes the search in `param`: the box's words as they are at the tap, not the last search that arrived. */
export function TypedLink({
  href,
  param,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  href: string;
  param: string;
}) {
  const typedRef = useContext(Typed);
  const router = useRouter();
  return (
    <Link
      {...props}
      href={href}
      onNavigate={(e) => {
        const now = typedRef?.current;
        if (!now) return;
        const to = new URL(href, location.href);
        to.searchParams.set(param, now);
        e.preventDefault();
        router.push(`${to.pathname}${to.search}`);
      }}
    />
  );
}
