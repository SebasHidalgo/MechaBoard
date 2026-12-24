"use client";

import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// A GET of the same page: the catalog's names closest to other words.
export function SearchField({
  action,
  query,
}: {
  action: string;
  query: string;
}) {
  const id = useId();
  return (
    <form
      role="search"
      method="get"
      action={action}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-2 gap-y-1.5"
    >
      <Label htmlFor={id} className="col-span-2">
        Buscar otro nombre
      </Label>
      <Input
        key={query}
        id={id}
        name="buscar"
        type="search"
        autoComplete="off"
        defaultValue={query}
        maxLength={120}
      />
      <Button type="submit" variant="outline" className="min-h-13">
        Buscar
      </Button>
    </form>
  );
}
