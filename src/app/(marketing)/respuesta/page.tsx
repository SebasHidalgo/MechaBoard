import { connection } from "next/server";
import { PILOT_FIELDS } from "@/lib/pilot";
import { Landing } from "../Landing";
import {
  PilotFieldError,
  PilotRefused,
  PilotSent,
  PilotToken,
} from "../PilotForm";

// Drawn on request, so no static shell to check (as the app's pages).
export const instant = false;
export { metadata } from "../Landing";

// The landing with a send's answer drawn with it, not streamed: shown with JavaScript off too (F2-J2, docs/forms.md). `/?enviado=`, `?piloto=` and `?campos=` come here (next.config.ts).
export default async function Page({ searchParams }: PageProps<"/respuesta">) {
  await connection();
  return (
    <Landing
      formToken={<PilotToken />}
      sentBefore={<PilotSent searchParams={searchParams} />}
      errorsBefore={Object.fromEntries(
        PILOT_FIELDS.map((name) => [
          name,
          <PilotFieldError
            key={name}
            name={name}
            searchParams={searchParams}
          />,
        ]),
      )}
      refused={<PilotRefused searchParams={searchParams} />}
    />
  );
}
