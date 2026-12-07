import { cookies } from "next/headers";
import { connection } from "next/server";
import { AnswerToast } from "@/components/ui/toast";
import { DoneLabel } from "@/features/landing/Demo";
import {
  INVITE_STEP,
  NEXT_STEP,
  PILOT_REFUSED,
  PILOT_SENT_COOKIE,
  RETYPE,
  SUCCESS,
  fieldsFromCodes,
  type FieldErrors,
} from "@/lib/pilot";
import { newFormToken } from "@/server/actions/once";

// Streamed into the static form, so the fields a person types in are never replaced.
export async function PilotToken() {
  await connection();
  return <input type="hidden" name="formToken" value={newFormToken()} />;
}

// A refusal of a send made before the scripts: its toast, the form still there.
export async function PilotRefused({
  searchParams,
}: {
  searchParams: PageProps<"/">["searchParams"];
}) {
  const { piloto, campos } = await searchParams;
  const said =
    typeof piloto === "string" && Object.hasOwn(PILOT_REFUSED, piloto)
      ? PILOT_REFUSED[piloto as keyof typeof PILOT_REFUSED]
      : Object.keys(fieldsFromCodes(campos)).length
        ? RETYPE
        : null;
  return said && <AnswerToast {...said} id="piloto" from={["piloto"]} />;
}

// The answer to a send made before the scripts (a toast), and the form's place taken (landing.css).
export async function PilotSent({
  searchParams,
}: {
  searchParams: PageProps<"/">["searchParams"];
}) {
  const { enviado } = await searchParams;
  // A shared link carries ?enviado=1 but not the sender's cookie: the form, for anyone else.
  if (enviado !== "1" || !(await cookies()).has(PILOT_SENT_COOKIE)) return null;
  return (
    <div className="done sent-before">
      <AnswerToast
        variant="success"
        text={SUCCESS}
        id="piloto"
        from={["enviado"]}
      />
      <DoneLabel />
      <p className="h3">{NEXT_STEP}</p>
      <p className="mt-3">{INVITE_STEP}</p>
    </div>
  );
}

// A field's problem from a send made before the scripts, at that field (?campos=, src/lib/pilot.ts).
export async function PilotFieldError({
  name,
  searchParams,
}: {
  name: keyof FieldErrors;
  searchParams: PageProps<"/">["searchParams"];
}) {
  const said = fieldsFromCodes((await searchParams).campos)[name];
  return (
    said && (
      <span id={`err-${name}`} className="err">
        {said}
      </span>
    )
  );
}
