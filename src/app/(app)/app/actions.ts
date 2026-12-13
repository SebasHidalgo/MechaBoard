"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { sessionAction } from "@/server/actions/build";

// A live signal's fetch again (docs/realtime.md, "How it works" 4): the page renders as the server allows now.
export const liveRefreshAction = sessionAction(
  { schema: z.object({}) },
  async () => {
    refresh();
  },
);
