// A photo as the phone sent it (docs/f2.md, R9): kept only if it is a JPEG, without its metadata (EXIF, location, comments).

/** Its bytes without APP1 to APP15 and comments, and its size from its frame; null when it is no JPEG. */
export function cleanJpeg(input: Uint8Array) {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) return null;
  const kept: Uint8Array[] = [input.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let scan = false;
  let i = 2;
  while (i + 4 <= input.length) {
    if (input[i] !== 0xff) return null;
    const marker = input[i + 1];
    // Fill bytes before a marker.
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    // The image data starts: the rest goes as it is.
    if (marker === 0xda) {
      kept.push(input.subarray(i));
      scan = true;
      break;
    }
    if (marker === 0xd9 || marker === 0x00) return null;
    const length = (input[i + 2] << 8) | input[i + 3];
    if (length < 2 || i + 2 + length > input.length) return null;
    const frame =
      marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame && length >= 7) {
      height = (input[i + 5] << 8) | input[i + 6];
      width = (input[i + 7] << 8) | input[i + 8];
    }
    const metadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!metadata) kept.push(input.subarray(i, i + 2 + length));
    i += 2 + length;
  }
  if (!scan || !width || !height) return null;
  const bytes = new Uint8Array(kept.reduce((n, k) => n + k.length, 0));
  let at = 0;
  for (const k of kept) {
    bytes.set(k, at);
    at += k.length;
  }
  return { bytes, width, height };
}
