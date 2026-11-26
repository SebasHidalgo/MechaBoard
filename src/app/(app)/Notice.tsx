"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

// A one-line notice carried across a redirect in the address (?aviso=…): shown once as a toast,
// then taken off the address so a reload or the back button never repeats it.
export function Notice() {
  const params = useSearchParams();
  const text = params.get("aviso");
  useEffect(() => {
    if (!text) return;
    toast.success(text);
    const url = new URL(window.location.href);
    url.searchParams.delete("aviso");
    window.history.replaceState(null, "", url);
  }, [text]);
  return null;
}
