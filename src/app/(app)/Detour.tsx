import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AuthFrame } from "./AuthFrame";

// Where a person belongs, said on the page with a link instead of a redirect from inside the
// streamed page (that one needs the scripts, and a slow phone has none yet).
export function Detour({
  eyebrow,
  title,
  lead,
  href,
  cta,
}: {
  eyebrow: string;
  title: string;
  lead: string;
  href: string;
  cta: string;
}) {
  return (
    <AuthFrame
      scene={{ step: "entrar" }}
      eyebrow={eyebrow}
      title={title}
      lead={<p>{lead}</p>}
    >
      <Button asChild size="lg" className="w-full">
        <Link href={href}>{cta}</Link>
      </Button>
    </AuthFrame>
  );
}

// The same words wherever a page needs the name first.
export function NameFirst({ next }: { next: string }) {
  return (
    <Detour
      eyebrow="Primera vez"
      title="Antes, su nombre"
      lead="Para seguir, díganos cómo se llama."
      href={`/entrar/nombre?next=${encodeURIComponent(next)}`}
      cta="Seguir"
    />
  );
}
