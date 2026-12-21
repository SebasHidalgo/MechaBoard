import { Suspense } from "react";
import { PILOT_FIELDS } from "@/lib/pilot";
import { Landing } from "./Landing";
import {
  PilotFieldError,
  PilotRefused,
  PilotSent,
  PilotToken,
} from "./PilotForm";

export { metadata } from "./Landing";

// Prerendered: each answer streams into its hole. An address with a send's answer is drawn whole by ./respuesta (next.config.ts).
export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <Landing
      formToken={
        <Suspense fallback={null}>
          <PilotToken />
        </Suspense>
      }
      sentBefore={
        <Suspense fallback={null}>
          <PilotSent searchParams={searchParams} />
        </Suspense>
      }
      errorsBefore={Object.fromEntries(
        PILOT_FIELDS.map((name) => [
          name,
          <Suspense key={name} fallback={null}>
            <PilotFieldError name={name} searchParams={searchParams} />
          </Suspense>,
        ]),
      )}
      refused={
        <Suspense fallback={null}>
          <PilotRefused searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}
