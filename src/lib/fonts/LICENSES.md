# Fonts

Latin subsets of three variable fonts from Google Fonts, each under the SIL Open Font License 1.1 (https://openfontlicense.org):

| File                  | Family                     | Axes                         | Source                                                       |
| --------------------- | -------------------------- | ---------------------------- | ------------------------------------------------------------ |
| `big-shoulders.woff2` | Big Shoulders              | `opsz` 10–72, `wght` 100–900 | https://fonts.google.com/specimen/Big+Shoulders              |
| `atkinson-next.woff2` | Atkinson Hyperlegible Next | `wght` 200–800               | https://fonts.google.com/specimen/Atkinson+Hyperlegible+Next |
| `atkinson-mono.woff2` | Atkinson Hyperlegible Mono | `wght` 200–800               | https://fonts.google.com/specimen/Atkinson+Hyperlegible+Mono |

`atkinson-next.woff2` is a modified version: `tools/brand/plain-zero.py` drew its zero plain, where the original's is slashed. The family has no Reserved Font Name, so it keeps its own.

They are self-hosted so `next/font/local` computes each fallback's metrics from the file (`docs/design-system.md`, "Type").
