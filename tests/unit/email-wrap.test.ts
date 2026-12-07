import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Email, withEmails } from "@/components/ui/email";
import { AnswerToast } from "@/components/ui/toast";

// The address Guillermo invited when it ran out of the toast (E4).
const LONG = "sebas.hidalgo2004+pruebaaaaaaaaaaaaaaaaaaaaaa@gmail.com";
const BROKEN =
  "sebas<wbr/>.hidalgo2004<wbr/>+pruebaaaaaaaaaaaaaaaaaaaaaa<wbr/>@gmail<wbr/>.com";

describe("an email in a narrow box", () => {
  it("offers its breaks before «@», «.» and «+»", () => {
    const html = renderToStaticMarkup(createElement(Email, { address: LONG }));
    expect(html).toContain(BROKEN);
  });

  it("may break inside a part only as a last resort, never break-all", () => {
    const html = renderToStaticMarkup(createElement(Email, { address: LONG }));
    expect(html).toContain("wrap-anywhere");
    expect(html).not.toContain("break-all");
  });

  it("is found inside a sentence, its closing punctuation left out", () => {
    const html = renderToStaticMarkup(
      createElement(
        "p",
        null,
        withEmails(`¿Reenviar la invitación a ${LONG}?`),
      ),
    );
    expect(html).toBe(
      `<p>¿Reenviar la invitación a <span class="wrap-anywhere">${BROKEN}</span>?</p>`,
    );
    expect(
      renderToStaticMarkup(createElement("p", null, withEmails("Sin correo."))),
    ).toBe("<p>Sin correo.</p>");
  });

  it("wraps in a toast, from the server's first render", () => {
    const html = renderToStaticMarkup(
      createElement(AnswerToast, {
        variant: "success",
        text: `Invitación enviada a ${LONG}.`,
        id: "invitar",
      }),
    );
    expect(html).toContain(`${BROKEN}</span>.`);
  });
});
