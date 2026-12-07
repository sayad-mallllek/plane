/**
 * Pure rules of the public resume application (`/trabalhe-conosco`):
 * required fields, email, LGPD consent, stored source and the
 * honeypot field against bots. No database and no storage.
 */
import { describe, expect, it } from "bun:test";
import { CURRICULO_ORIGEM, isRoboNaIsca, validateInscricaoDoSite } from "@modules/curriculo/curriculo.rules";

const AGORA = new Date("2026-09-22T12:00:00.000Z");

const completo = {
  name: "  Ana Souza ",
  email: " ANA@exemplo.com ",
  phone: "(67) 99999-1234",
  position: "Programadora",
  city: "Campo Grande",
  message: "Tenho experiência com suporte.",
  aceite_lgpd: "true",
};

const campos = (body: Record<string, unknown>) => validateInscricaoDoSite(body, AGORA);

describe("validateInscricaoDoSite", () => {
  it("accepts the complete application, trims spaces and stores the site source", () => {
    const { data, errors } = campos(completo);
    expect(errors).toEqual([]);
    expect(data).toMatchObject({
      name: "Ana Souza",
      email: "ana@exemplo.com",
      phone: "(67) 99999-1234",
      position: "Programadora",
      city: "Campo Grande",
      message: "Tenho experiência com suporte.",
      source: CURRICULO_ORIGEM.SITE,
      chatSessionId: null,
    });
    expect(data.consentAt).toEqual(AGORA);
  });

  it("the message is optional", () => {
    const { data, errors } = campos({ ...completo, message: "  " });
    expect(errors).toEqual([]);
    expect(data.message).toBeNull();
  });

  it("requires each required field on the field itself", () => {
    const { errors } = campos({ aceite_lgpd: "true" });
    expect(errors.map((e) => e.path)).toEqual(["name", "email", "phone", "position", "city"]);
    expect(errors[0]).toEqual({ path: "name", message: "Enter your name." });
  });

  it("rejects an email without an email format", () => {
    expect(campos({ ...completo, email: "ana.exemplo.com" }).errors).toEqual([
      { path: "email", message: "Enter a valid email." },
    ]);
  });

  it("rejects a phone with fewer than 10 digits", () => {
    expect(campos({ ...completo, phone: "3321-0000" }).errors).toEqual([
      { path: "phone", message: "Enter the phone number with area code." },
    ]);
  });

  it("without the LGPD consent nothing is stored", () => {
    expect(campos({ ...completo, aceite_lgpd: "false" }).errors).toEqual([
      { path: "aceite_lgpd", message: "You must consent to the storage of your data." },
    ]);
  });

  it("consent counts as checked in the form or as true", () => {
    expect(campos({ ...completo, aceite_lgpd: "on" }).errors).toEqual([]);
    expect(campos({ ...completo, aceite_lgpd: true }).errors).toEqual([]);
  });
});

describe("isRoboNaIsca", () => {
  it("a filled honeypot field is a bot", () => {
    expect(isRoboNaIsca({ sobrenome: "http://spam" })).toBe(true);
  });

  it("people leave the honeypot blank", () => {
    expect(isRoboNaIsca({ sobrenome: "  " })).toBe(false);
    expect(isRoboNaIsca({})).toBe(false);
  });
});
