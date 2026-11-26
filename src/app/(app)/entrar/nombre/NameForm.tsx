"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthFrame } from "../../AuthFrame";
import { RoleFormChoice } from "../../RoleFormChoice";
import { SignOutButton } from "../../SignOutButton";
import { saveName } from "../../actions";
import { brand } from "@/lib/brand";

// First sign-in with an email code: the board's blank name tag fills in as the person types.
export function NameForm({ next, failed }: { next: string; failed: boolean }) {
  const [name, setName] = useState("");
  return (
    <AuthFrame
      scene={{ step: "nombre", name }}
      eyebrow="Primera vez · su nombre"
      title="¿Cómo se llama?"
      lead={<p>Así va a aparecer en {brand.name}.</p>}
    >
      <form action={saveName} className="grid gap-4">
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-1.5">
          <Label htmlFor="name">Nombre y apellido</Label>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            minLength={2}
            maxLength={120}
            className="h-14"
            aria-invalid={failed || undefined}
            aria-describedby={failed ? "name-error" : undefined}
          />
          {failed && (
            <p
              id="name-error"
              className="text-app-label font-semibold text-danger"
            >
              Escriba su nombre, por lo menos 2 letras.
            </p>
          )}
        </div>
        <RoleFormChoice
          options={["Dueño, Mecánico", "Dueña, Mecánica"]}
          legend="¿Cómo se lee su rol? (opcional)"
          hint="Puede dejarlo para después, en su perfil."
        />
        <Button type="submit" size="lg" className="w-full">
          Seguir
        </Button>
      </form>
      <SignOutButton />
    </AuthFrame>
  );
}
