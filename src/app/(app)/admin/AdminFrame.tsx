import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";
import { PersonMenu } from "../PersonMenu";
import { TabBar, TopNav, type NavItem } from "../SectionNav";

const SECTIONS: NavItem[] = [
  { href: "/admin", label: "Solicitudes", icon: "requests", exact: true },
  {
    href: "/admin/invitaciones",
    label: "Invitaciones",
    icon: "invitations",
    also: ["/admin/invitar"],
  },
  { href: "/admin/talleres", label: "Talleres", icon: "shops" },
  { href: "/admin/catalogo", label: "Catálogo", icon: "catalog" },
  { href: "/admin/registro", label: "Registro", icon: "log" },
];

// Administración's frame, in the shop app's language: the bar, its sections (a tab bar below 1024 px), one centred column.
export function AdminFrame({
  person,
  children,
}: {
  person: { name: string; email?: string };
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="top-bar sticky top-0 z-sticky border-b-2 border-border-strong bg-surface-paper">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6 md:gap-4 lg:px-8">
          <Link href="/admin" className="hidden items-center sm:inline-flex">
            <Wordmark className="text-[1.625rem]" />
          </Link>
          <span
            aria-hidden="true"
            className="hidden h-8 w-0.5 bg-border-subtle sm:block"
          />
          <span className="grid min-w-0 leading-tight">
            <span className="truncate text-app-field font-bold">
              Administración
            </span>
            <span className="truncate text-app-meta font-semibold text-ink-muted">
              La plataforma
            </span>
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-2 md:gap-4">
            <TopNav items={SECTIONS} from="lg" />
            <PersonMenu
              person={person}
              place={<span className="font-bold">Administración</span>}
              links={[
                {
                  href: "/admin/seguridad",
                  label: "Seguridad",
                  icon: "seguridad",
                },
              ]}
            />
          </div>
        </div>
      </header>
      {/* Phones and tablets keep room for the tab bar. */}
      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pt-6 pb-28 sm:px-6 md:pt-10 lg:px-8 lg:pb-16">
        {children}
        <p className="mt-12 border-t-2 border-border-subtle pt-4 text-app-label text-ink-muted">
          Solo datos de la plataforma: ningún carro, cliente ni orden de un
          taller.
        </p>
      </main>
      <TabBar items={SECTIONS} from="lg" />
    </div>
  );
}
