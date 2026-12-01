import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { signOut } from "./actions";

// The way out of first-run screens: someone who signed in with the wrong email is never stuck.
export function SignOutButton() {
  return (
    <ActionForm action={signOut} className="mt-3">
      <Button type="submit" variant="ghost" size="sm" className="w-full">
        ¿No es usted? Cerrar sesión
      </Button>
    </ActionForm>
  );
}
