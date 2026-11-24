import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Our text-* sizes (globals.css) must merge as font sizes, or they evict text colours.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "display-1",
            "display-2",
            "display-3",
            "display-4",
            "lead",
            "sub",
            "app-meta",
            "app-label",
            "app-body",
            "app-field",
            "app-title",
            "app-figure",
            "app-hero",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
