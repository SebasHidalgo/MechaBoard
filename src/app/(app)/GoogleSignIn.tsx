import Image from "next/image";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { continueWithGoogle } from "./actions";

// "o", then Google's own button: white, the standard G, unaltered.
export function GoogleSignIn({ next }: { next: string }) {
  return (
    <>
      <div
        className="my-5 flex items-center gap-3 text-app-label font-semibold text-ink-muted"
        aria-hidden="true"
      >
        <span className="h-0.5 flex-1 bg-border-subtle" />o
        <span className="h-0.5 flex-1 bg-border-subtle" />
      </div>
      <ActionForm action={continueWithGoogle}>
        <input type="hidden" name="next" value={next} />
        <Button
          type="submit"
          variant="outline"
          size="lg"
          className="w-full bg-surface-raised"
        >
          <Image
            src="/brand/google-g.svg"
            alt=""
            width={20}
            height={20}
            unoptimized
          />
          Continuar con Google
        </Button>
      </ActionForm>
    </>
  );
}
