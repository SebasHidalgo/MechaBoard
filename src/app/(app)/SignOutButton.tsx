import { Button } from "@/components/ui/button";
import { SIGN_OUT } from "@/shared/paths";

// The way out of first-run screens: someone who signed in with the wrong email is never stuck.
export function SignOutButton() {
  return (
    <form action={SIGN_OUT} method="post" className="mt-3">
      <Button type="submit" variant="ghost" size="sm" className="w-full">
        ¿No es usted? Cerrar sesión
      </Button>
    </form>
  );
}
