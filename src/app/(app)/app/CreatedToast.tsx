"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { AnswerToast } from "@/components/ui/toast";

// ?creado=<id>, once, wherever the person lands after creating this shop; the address drops it after.
export function CreatedToast({
  shopId,
  shopName,
}: {
  shopId: string;
  shopName: string;
}) {
  const created = useSearchParams().get("creado");
  useEffect(() => {
    if (!created) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("creado");
    window.history.replaceState(null, "", url);
  }, [created]);
  if (created !== shopId) return null;
  return (
    <AnswerToast
      variant="success"
      text={`Listo: «${shopName}» quedó creado y está a su nombre.`}
      id="creado"
      stamp={created}
    />
  );
}
