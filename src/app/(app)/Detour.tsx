import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AuthFrame } from "./AuthFrame";

// A link, not a redirect: one from inside a streamed page needs scripts a slow phone lacks yet.
export function Detour({
  title,
  lead,
  href,
  cta,
}: {
  title: string;
  lead: string;
  href: string;
  cta: string;
}) {
  return (
    <AuthFrame scene={{ step: "entrar" }} title={title}>
      <Notice className="mb-5">{lead}</Notice>
      <Button asChild size="lg" className="w-full min-w-0">
        {/* A plain link: it leaves the shop's pages, which loads a new document (docs/tenancy.md). */}
        <a href={href}>
          <span className="min-w-0 truncate">{cta}</span>
        </a>
      </Button>
    </AuthFrame>
  );
}

// The same words wherever a page needs the name first.
export function NameFirst({ next }: { next: string }) {
  return (
    <Detour
      title="Antes, su nombre"
      lead="Para seguir, díganos cómo se llama."
      href={`/entrar/nombre?next=${encodeURIComponent(next)}`}
      cta="Seguir"
    />
  );
}
