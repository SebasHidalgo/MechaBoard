import { brand } from "@/lib/brand";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-start justify-center gap-3 px-6 py-24">
      <h1 className="text-3xl font-semibold tracking-tight">{brand.name}</h1>
      <p className="max-w-md text-lg text-neutral-600">{brand.tagline}</p>
    </main>
  );
}
