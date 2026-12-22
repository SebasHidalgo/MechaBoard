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
const Searched = createContext("");

/** `searched`: the search the page's answer is for, which its links already carry. */
export function SearchTyped({
  searched,
  children,
}: {
  searched: string;
  children: ReactNode;
}) {
  const typedRef = useRef("");
  return (
    <Typed value={typedRef}>
      <Searched value={searched.trim()}>{children}</Searched>
    </Typed>
  );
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
  const searched = useContext(Searched);
  const router = useRouter();
  return (
    <Link
      {...props}
      href={href}
      onNavigate={(e) => {
        const now = typedRef?.current;
        // Caught up: the page's own address says it, a plate as the shop writes it.
        if (!now || now === searched) return;
        const to = new URL(href, location.href);
        to.searchParams.set(param, now);
        e.preventDefault();
        router.push(`${to.pathname}${to.search}`);
      }}
    />
  );
}
