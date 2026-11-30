import { Demo } from "@/features/landing/Demo";
import { newFormToken } from "@/server/actions/once";

// The pilot form with its one-time token, and its thank-you after a send made before the scripts.
export async function PilotForm({
  searchParams,
}: {
  searchParams: PageProps<"/">["searchParams"];
}) {
  const { enviado } = await searchParams;
  return <Demo formToken={newFormToken()} sent={enviado === "1"} />;
}
