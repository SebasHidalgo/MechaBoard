import { connection } from "next/server";
import { AnswerToast } from "@/components/ui/toast";
import { DoneLabel } from "@/features/landing/Demo";
import { NEXT_STEP, SUCCESS } from "@/lib/pilot";
import { newFormToken } from "@/server/actions/once";

// Streamed into the static form, so the fields a person types in are never replaced.
export async function PilotToken() {
  await connection();
  return <input type="hidden" name="formToken" value={newFormToken()} />;
}

// The answer to a send made before the scripts (a toast), and the form's place taken (landing.css).
export async function PilotSent({
  searchParams,
}: {
  searchParams: PageProps<"/">["searchParams"];
}) {
  const { enviado } = await searchParams;
  if (enviado !== "1") return null;
  return (
    <div className="done sent-before">
      <AnswerToast variant="success" text={SUCCESS} id="piloto" />
      <DoneLabel />
      <p className="h3">{NEXT_STEP}</p>
    </div>
  );
}
