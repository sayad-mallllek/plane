/**
 * The customer's rating in the transcript print: only with
 * `chat.ver_avaliacao`. Without the action, the fields do not even appear (a "—"
 * would suggest the customer did not rate). Pure.
 * Run with `bun test core/components/print`.
 */
import { describe, expect, it } from "bun:test";
import { buildCamposDaAvaliacao } from "@/components/print/documents/campos-da-avaliacao";

const avaliada = { rating_score: 4, rating_comment: "Resolveu rápido" };

describe("buildCamposDaAvaliacao", () => {
  it("with the action, shows the score and the comment", () => {
    expect(buildCamposDaAvaliacao(avaliada, true)).toEqual([
      { label: "Rating", value: "4" },
      { label: "Rating comment", value: "Resolveu rápido" },
    ]);
  });

  it("with the action and no rating, shows the dash", () => {
    expect(buildCamposDaAvaliacao({ rating_score: null, rating_comment: null }, true)).toEqual([
      { label: "Rating", value: "—" },
      { label: "Rating comment", value: "—" },
    ]);
  });

  it("without the action, no rating fields", () => {
    expect(buildCamposDaAvaliacao(avaliada, false)).toEqual([]);
  });
});
