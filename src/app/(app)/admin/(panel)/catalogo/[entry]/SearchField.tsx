"use client";

import Form from "next/form";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// The same page with the catalog's names closest to other words; what is written in «Agregarlo» stays.
export function SearchField({
  action,
  query,
}: {
  action: string;
  query: string;
}) {
  const id = useId();
  return (
    <Form
      role="search"
      action={action}
      scroll={false}
      prefetch={false}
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
    </Form>
  );
}
