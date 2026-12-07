/**
 * Changing the assignee e-mail via the WhatsApp bot (legacy
 * `menuAtualizarEmail.php`, which wrote to `responsaveis_emaillog`): validates,
 * stores in `entity_contacts` and leaves the before/after in the audit log. No database.
 */
import { describe, expect, it, mock } from "bun:test";
import { createResponsavelEmailService, type ResponsavelEmailDeps } from "@modules/interno-chat/responsavel-email";
import { FieldValidationError, NotFoundError } from "@utils/erro-de-dominio";

const WS = "11111111-1111-4111-8111-111111111111";
const CONTATO = "22222222-2222-4222-8222-222222222222";
const SESSAO = "33333333-3333-4333-8333-333333333333";

const makeService = (over: Record<string, unknown> = {}) => {
  const dao = {
    findContato: mock(async () => ({ id: CONTATO, email: "velho@pref.gov.br" })),
    saveEmail: mock(async () => undefined),
    ...over,
  } as unknown as ResponsavelEmailDeps["dao"];
  const audit = mock(async () => undefined);
  return { service: createResponsavelEmailService({ dao, audit }), dao, audit };
};

describe("ResponsavelEmailService.update", () => {
  it("stores lowercase and records before/after with the chat origin", async () => {
    const { service, dao, audit } = makeService();
    const r = await service.update(WS, { contact_id: CONTATO, email: " Novo@Pref.gov.br ", session_id: SESSAO });
    expect(r).toEqual({ previous_email: "velho@pref.gov.br", email: "novo@pref.gov.br" });
    expect((dao.saveEmail as any).mock.calls[0]).toEqual([CONTATO, "novo@pref.gov.br"]);
    expect((audit as any).mock.calls[0][0]).toMatchObject({
      workspaceId: WS,
      entity: "entity_contact",
      entityId: CONTATO,
      action: "update",
      changes: { email: { de: "velho@pref.gov.br", para: "novo@pref.gov.br" } },
      metadata: { origem: "chat", chat_session_id: SESSAO },
    });
  });

  it("an invalid e-mail comes back on the email field", async () => {
    const { service, dao } = makeService();
    const erro = await service.update(WS, { contact_id: CONTATO, email: "fulano@" }).catch((e) => e);
    expect(erro).toBeInstanceOf(FieldValidationError);
    expect(erro.errors).toEqual([{ path: "email", message: "Invalid email. Check it and send again." }]);
    expect(dao.saveEmail).not.toHaveBeenCalled();
  });

  it("an assignee from another workspace or deleted: not found", async () => {
    const { service } = makeService({ findContato: mock(async () => null) });
    expect(service.update(WS, { contact_id: CONTATO, email: "a@b.com" })).rejects.toBeInstanceOf(NotFoundError);
  });
});
