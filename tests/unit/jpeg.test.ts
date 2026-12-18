import { describe, expect, it } from "vitest";
import { cleanJpeg } from "@/server/photos/jpeg";

// A photo's metadata never reaches Storage (docs/f2.md, R9, F2-I): the server keeps a JPEG's image and drops the rest.

const segment = (marker: number, body: number[]) => [
  0xff,
  marker,
  (body.length + 2) >> 8,
  (body.length + 2) & 0xff,
  ...body,
];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const JFIF = segment(0xe0, [...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const EXIF = segment(0xe1, [
  ...ascii("Exif"),
  0,
  0,
  ...ascii("GPSLatitude 9.9281 N GPSLongitude 84.0907 W"),
]);
const COMMENT = segment(0xfe, ascii("Tomada en San José"));
// A frame of 1600 × 1200, three components.
const FRAME = segment(
  0xc0,
  [8, 0x04, 0xb0, 0x06, 0x40, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
);
const SCAN = [
  0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0, 0x12, 0x34, 0x56,
  0xff, 0xd9,
];
const jpeg = (...parts: number[][]) =>
  new Uint8Array([0xff, 0xd8, ...parts.flat()]);
const text = (b: Uint8Array) => Buffer.from(b).toString("latin1");

describe("cleanJpeg", () => {
  it("drops the location, the other metadata and the comments, and keeps the image as it is", () => {
    const sent = jpeg(JFIF, EXIF, COMMENT, FRAME, SCAN);
    const kept = cleanJpeg(sent);
    expect(kept).toMatchObject({ width: 1600, height: 1200 });
    expect(text(kept!.bytes)).not.toMatch(/Exif|GPS|San Jos/);
    expect([...kept!.bytes]).toEqual([0xff, 0xd8, ...JFIF, ...FRAME, ...SCAN]);
  });

  it("refuses what is no JPEG: another image, a cut file, a frame without its scan", () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(cleanJpeg(png)).toBeNull();
    expect(cleanJpeg(jpeg(JFIF, FRAME).subarray(0, 20))).toBeNull();
    expect(cleanJpeg(jpeg(JFIF, FRAME))).toBeNull();
    expect(cleanJpeg(jpeg(JFIF, SCAN))).toBeNull();
    expect(cleanJpeg(new Uint8Array())).toBeNull();
  });
});
