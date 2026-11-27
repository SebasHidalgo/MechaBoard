import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

const supabaseUrl = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

// Server components, actions and route handlers: the session lives in cookies (proxy.ts refreshes it).
export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(supabaseUrl(), supabaseKey(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list)
            store.set(name, value, options);
        } catch {
          // Server components cannot set cookies; the proxy already refreshed the session.
        }
      },
    },
  });
}
