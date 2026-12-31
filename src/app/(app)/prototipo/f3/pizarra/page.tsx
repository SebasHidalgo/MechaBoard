import type { Metadata } from "next";
import { BoardPage } from "./BoardPage";

export const metadata: Metadata = { title: "La pizarra" };

export default function Page() {
  return <BoardPage />;
}
