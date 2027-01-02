import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";

/** The form's button and its way out, at its foot. */
export function FormActions({
  label,
  pendingLabel,
  pending,
  cancelHref,
}: {
  label: string;
  pendingLabel: string;
  pending: boolean;
  cancelHref: string;
}) {
  return (
    <div className="flex flex-col gap-3 border-t-2 border-border-subtle pt-6 sm:flex-row sm:items-center">
      <Button
        type="submit"
        size="lg"
        pending={pending}
        className="w-full sm:w-auto"
      >
        {pending ? pendingLabel : label}
      </Button>
      <Link
        href={cancelHref}
        className={buttonVariants({
          variant: "ghost",
          size: "lg",
          className: "w-full sm:w-auto",
        })}
      >
        Cancelar
      </Link>
    </div>
  );
}
