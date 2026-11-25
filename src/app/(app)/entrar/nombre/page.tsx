import type { Metadata } from "next";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safeNext } from "@/server/auth/rules";
import { saveName } from "../../actions";

export const metadata: Metadata = {
  title: "Su nombre",
  robots: { index: false },
};
export const instant = false;

// First sign-in with an email code: Google gives the name, the code does not.
export default async function Page({
  searchParams,
}: PageProps<"/entrar/nombre">) {
  await connection();
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  const failed = params.error === "1";
  return (
    <>
      <h1 className="font-display text-[2rem] leading-none font-black tracking-tight">
        ¿Cómo se llama?
      </h1>
      <p className="mt-2 text-ink-muted">Así lo verá su equipo en el taller.</p>
      <form action={saveName} className="mt-8 grid gap-3">
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-1.5">
          <Label htmlFor="name">Su nombre</Label>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={120}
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
        <Button type="submit" variant="ink" size="lg">
          Seguir
        </Button>
      </form>
    </>
  );
}
