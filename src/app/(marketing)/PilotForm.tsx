import { connection } from "next/server";
import { SUCCESS } from "@/lib/pilot";
import { newFormToken } from "@/server/actions/once";

// Streamed into the static form, so the fields a person types in are never replaced.
export async function PilotToken() {
  await connection();
  return <input type="hidden" name="formToken" value={newFormToken()} />;
}

// The thank-you after a send made before the scripts; the form beside it hides (landing.css).
export async function PilotSent({
  searchParams,
}: {
  searchParams: PageProps<"/">["searchParams"];
}) {
  const { enviado } = await searchParams;
  if (enviado !== "1") return null;
  return (
    <div className="done sent-before" role="status">
      <p className="h3">{SUCCESS}</p>
    </div>
  );
}
