/**
 * Email and phone that the client informs in the site pre-chat. They are required
 * and return to the right field when rejected; the phone is stored in the same
 * format as WhatsApp (digits only, with country code), which is what the Owners
 * registration and the customer history compare. Pure, no database.
 */
import { describe, expect, it } from "bun:test";
import { parseContatoDoPrechat } from "@/prechat";

describe("parseContatoDoPrechat", () => {
  it("accepts email and phone, normalizing both", () => {
    expect(parseContatoDoPrechat({ email: "  Maria@Prefeitura.MS.gov.br ", phone: "(67) 99999-0000" })).toEqual({
      ok: true,
      data: { email: "maria@prefeitura.ms.gov.br", phone: "5567999990000" },
    });
  });

  it("a phone that already comes with a country code stays as is", () => {
    const resultado = parseContatoDoPrechat({ email: "a@b.com", phone: "+55 67 3333-4444" });
    expect(resultado).toEqual({ ok: true, data: { email: "a@b.com", phone: "556733334444" } });
  });

  it("requires both, each on its own field", () => {
    expect(parseContatoDoPrechat({})).toEqual({
      ok: false,
      errors: [
        { path: "email", message: "Enter the email." },
        { path: "phone", message: "Enter the phone." },
      ],
    });
  });

  it("rejects an email without a domain and a phone without an area code", () => {
    expect(parseContatoDoPrechat({ email: "maria@", phone: "9999-0000" })).toEqual({
      ok: false,
      errors: [
        { path: "email", message: "Invalid email." },
        { path: "phone", message: "Invalid phone. Include the area code." },
      ],
    });
  });
});
