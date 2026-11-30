"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

// ?aviso=… shown once as a toast, then dropped from the address so a reload never repeats it.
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
