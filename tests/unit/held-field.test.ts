import { describe, expect, it } from "vitest";
import { hold, holdable, release } from "@/lib/held-field";

// A field as the browser's: its value an accessor on the prototype, as HTMLTextAreaElement's is.
class Field {
  #value = "";
  get value() {
    return this.#value;
  }
  set value(v: string) {
    this.#value = String(v);
  }
}
holdable(Field.prototype);
holdable(Field.prototype);

describe("a held field (F2-J)", () => {
  it("keeps what was typed when React writes its saved text, and takes writes again once released", () => {
    const area = new Field();
    area.value = "Escrito antes de los scripts.";
    hold(area);
    area.value = "Nota guardada.\r\nSegunda línea.";
    expect(area.value).toBe("Escrito antes de los scripts.");
    release(area);
    area.value = "Guardado después.";
    expect(area.value).toBe("Guardado después.");
  });

  it("holds only that field: every other one takes its writes", () => {
    const area = new Field();
    const other = new Field();
    hold(area);
    other.value = "Otra.";
    expect(other.value).toBe("Otra.");
    release(area);
  });

  it("still lets React track the field through the prototype's accessor, held or not", () => {
    const area = new Field();
    const own = Object.getOwnPropertyDescriptor(Field.prototype, "value")!;
    expect(own.configurable).toBe(true);
    // React's value tracker wraps the prototype's accessor on the field itself.
    let tracked = "";
    Object.defineProperty(area, "value", {
      configurable: true,
      get() {
        return own.get!.call(this);
      },
      set(v: string) {
        tracked = v;
        own.set!.call(this, v);
      },
    });
    area.value = "Escrito.";
    hold(area);
    area.value = "Guardado.";
    expect(area.value).toBe("Escrito.");
    release(area);
    area.value = "Nuevo.";
    expect([area.value, tracked]).toEqual(["Nuevo.", "Nuevo."]);
  });
});
