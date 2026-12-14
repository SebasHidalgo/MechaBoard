import type { Metadata } from "next";
import { NOT_FOUND_TITLE, NotFoundPage } from "@/components/page-answers";

export const metadata: Metadata = {
  title: NOT_FOUND_TITLE,
  robots: { index: false },
};

// A missing page, on the landing or in the app: the start first, then the way in.
export default function NotFound() {
  return <NotFoundPage />;
}
