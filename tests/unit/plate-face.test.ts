import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CompareList } from "@/components/compare-list";
import { TrailText } from "@/components/ui/trail-text";
import { compareForms } from "@/lib/form-changes";
import { vehicleParts } from "@/lib/form-parts";
import { line, linked, plated } from "@/lib/line";

// A plate's zero is slashed wherever it shows, so it never reads as the letter O; any other number's is plain (docs/design-system.md, "Type").
const inPlateFace = (html: string) =>
  [
    ...html.matchAll(
      /class="[^"]*\bplate-text\b[^"]*"[^>]*>(?:<[^>]*>)*([^<]+)/g,
    ),
  ].map((m) => m[1]);

describe("a plate's face", () => {
  it("a history line draws its plate in it, a link or not, and nothing else", () => {
    const html = renderToStaticMarkup(
      createElement(TrailText, {
        line: line`${linked("Ana", "/a")} recibió ${plated("BÑO-060", "/v")} y ${plated("CÑ-100")}: R-0100.`,
      }),
    );
    expect(inPlateFace(html)).toEqual(["BÑO-060", "CÑ-100"]);
  });

  it("two versions of a vehicle draw their plates in it, and the year in the text's", () => {
    const v = {
      plate: "BÑO-060",
      noPlate: "",
      type: "car",
      make: "",
      model: "",
      year: "2000",
      color: "",
      vin: "",
      fuel: "",
      engine: "",
      notes: "",
      ownerId: "",
    } as never;
    const both = compareForms(
      vehicleParts,
      v,
      { ...(v as object), plate: "BÑO-066", year: "2006" } as never,
      { ...(v as object), plate: "BÑO-660" } as never,
    );
    const html = renderToStaticMarkup(
      createElement(CompareList, {
        other: { name: "Beto", of: "Beto" } as never,
        rows: both.rows,
        also: both.also,
      }),
    );
    expect(html).toContain("2006");
    expect(inPlateFace(html)).toEqual(["BÑO-066", "BÑO-660"]);
  });
});
