import { glProbe } from "./env";

// Server-rendered inline script; place it before the story in the layout.
export function GlProbe() {
  return <script dangerouslySetInnerHTML={{ __html: glProbe }} />;
}
