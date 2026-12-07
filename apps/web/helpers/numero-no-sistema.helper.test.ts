/**
 * "Human Resources · RECUR1-7": the ticket number in the system always with the
 * system name, because the acronym generated on import does not say which it is.
 * Run with `bun test helpers/numero-no-sistema.helper.test.ts`.
 */
import { describe, expect, it } from "bun:test";
import { formatNumeroNoSistema } from "@/helpers/numero-no-sistema.helper";

describe("formatNumeroNoSistema", () => {
  it("joins the system name and the number", () => {
    expect(formatNumeroNoSistema({ name: "Recursos Humanos", identifier: "RECUR1" }, 7)).toBe(
      "Recursos Humanos · RECUR1-7"
    );
  });

  it("accepts the ready-made system number", () => {
    expect(formatNumeroNoSistema({ name: "Recursos Humanos" }, "RECUR1-7")).toBe("Recursos Humanos · RECUR1-7");
  });

  it("without the name, only the number remains", () => {
    expect(formatNumeroNoSistema({ identifier: "RECUR1" }, 7)).toBe("RECUR1-7");
    expect(formatNumeroNoSistema({ name: null }, "RECUR1-7")).toBe("RECUR1-7");
  });

  it("without system or number, there is nothing to show", () => {
    expect(formatNumeroNoSistema(null, 7)).toBeNull();
    expect(formatNumeroNoSistema({ name: "RH" }, null)).toBeNull();
  });
});
