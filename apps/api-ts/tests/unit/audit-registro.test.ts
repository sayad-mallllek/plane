/**
 * Record cited by the audit trail: readable label and route that opens the screen.
 *
 * The "Registro" column showed only the first 8 characters of the uuid ("Chamado
 * b9cc59d1"), and nobody could tell WHICH issue the person had opened or
 * changed. These are the pure rules that turn the trail row into something
 * the administrator can read and click.
 */

import { describe, expect, test } from "bun:test";
import { describeRegistro, chaveDoRegistro } from "@modules/audit/registro";

const SLUG = "quality";

const linha = (entity: string, entityId: string, extra: Record<string, unknown> = {}) => ({
  entity,
  entityId,
  metadata: {},
  changes: {},
  ...extra,
});

describe("issue", () => {
  const chamado = {
    id: "11111111-1111-1111-1111-111111111111",
    name: "Erro no relatório de IPTU",
    sequenceId: 12,
    projectId: "22222222-2222-2222-2222-222222222222",
    ticketSequence: 34,
    ticketYear: 2026,
    deletedAt: null,
    project: { identifier: "QLT" },
  };

  test("the label carries the system identifier, the annual number and the title", () => {
    const registro = describeRegistro(linha("issue", chamado.id), chamado, SLUG);
    expect(registro.rotulo).toBe("Ticket QLT-12 (34-2026) Erro no relatório de IPTU");
    expect(registro.tipo).toBe("issue");
    expect(registro.id).toBe(chamado.id);
  });

  test("the path opens the issue on the system's detail screen", () => {
    const registro = describeRegistro(linha("issue", chamado.id), chamado, SLUG);
    expect(registro.caminho).toBe(`/quality/projects/${chamado.projectId}/issues/${chamado.id}`);
  });

  test("an issue without an annual number shows only the identifier and the title", () => {
    const semNumero = { ...chamado, ticketSequence: null, ticketYear: null };
    expect(describeRegistro(linha("issue", chamado.id), semNumero, SLUG).rotulo).toBe(
      "Ticket QLT-12 Erro no relatório de IPTU"
    );
  });

  test("a long title is cut: the label is a table row, not the whole issue", () => {
    const comprido = { ...chamado, name: "a".repeat(200) };
    const { rotulo } = describeRegistro(linha("issue", chamado.id), comprido, SLUG);
    expect(rotulo.length).toBeLessThan(100);
    expect(rotulo.endsWith("…")).toBe(true);
  });

  test("a deleted issue stays readable, but without a link", () => {
    const excluido = { ...chamado, deletedAt: new Date("2026-03-01T10:00:00Z") };
    const registro = describeRegistro(linha("issue", chamado.id), excluido, SLUG);
    expect(registro.rotulo).toBe("Ticket QLT-12 (34-2026) Erro no relatório de IPTU (removed)");
    expect(registro.caminho).toBeNull();
  });
});

describe("record that disappeared from the database", () => {
  test("reuses the name stored in the metadata and marks it as removed", () => {
    const registro = describeRegistro(
      linha("issue", "33333333-3333-3333-3333-333333333333", { metadata: { name: "Chamado do legado" } }),
      null,
      SLUG
    );
    expect(registro.rotulo).toBe("Ticket Chamado do legado (removed)");
    expect(registro.caminho).toBeNull();
  });

  test("reuses the previous value from the diff when the metadata has no name", () => {
    const registro = describeRegistro(
      linha("entity", "44444444-4444-4444-4444-444444444444", {
        changes: { name: { de: "Prefeitura de Palmeira", para: "Prefeitura de Palmeira das Missões" } },
      }),
      null,
      SLUG
    );
    expect(registro.rotulo).toBe("Entity Prefeitura de Palmeira (removed)");
  });

  test("with no name stored, falls back to the start of the id instead of lying", () => {
    const registro = describeRegistro(linha("issue", "55555555-5555-5555-5555-555555555555"), null, SLUG);
    expect(registro.rotulo).toBe("Ticket 55555555 (removed)");
    expect(registro.caminho).toBeNull();
  });
});

describe("request (triage)", () => {
  const solicitacao = {
    id: "66666666-6666-6666-6666-666666666666",
    name: "Instalar o módulo de protocolo",
    projectId: "77777777-7777-7777-7777-777777777777",
    deletedAt: null,
    entity: { name: "Prefeitura de Palmeira" },
    intakeIssues: [{ status: -2 }],
  };

  test("the label joins the title and the entity that requested it", () => {
    const { rotulo } = describeRegistro(linha("intake", solicitacao.id), solicitacao, SLUG);
    expect(rotulo).toBe("Request Instalar o módulo de protocolo (Prefeitura de Palmeira)");
  });

  test("opens the request in the global triage, in any status", () => {
    for (const status of [-3, -2, -1, 0, 1, 2, 3]) {
      const naSituacao = { ...solicitacao, intakeIssues: [{ status }] };
      const { caminho } = describeRegistro(linha("intake", solicitacao.id), naSituacao, SLUG);
      expect(caminho).toBe(`/quality/global-intake/?projectId=${solicitacao.projectId}&inboxIssueId=${solicitacao.id}`);
    }
  });
});

describe("demais tipos", () => {
  test("a comment points to the commented issue", () => {
    const comentario = {
      id: "88888888-8888-8888-8888-888888888888",
      deletedAt: null,
      issueId: "11111111-1111-1111-1111-111111111111",
      projectId: "22222222-2222-2222-2222-222222222222",
      issue: { name: "Erro no relatório", sequenceId: 12, project: { identifier: "QLT" } },
    };
    const registro = describeRegistro(linha("comment", comentario.id), comentario, SLUG);
    expect(registro.rotulo).toBe("Comment on QLT-12 Erro no relatório");
    expect(registro.caminho).toBe(`/quality/projects/${comentario.projectId}/issues/${comentario.issueId}`);
  });

  test("an attachment shows the file name and has no screen of its own to open", () => {
    const anexo = { id: "99999999-9999-9999-9999-999999999999", deletedAt: null, attributes: { name: "contrato.pdf" } };
    const registro = describeRegistro(linha("attachment", anexo.id), anexo, SLUG);
    expect(registro.rotulo).toBe("Attachment contrato.pdf");
    expect(registro.caminho).toBeNull();
  });

  test("an entity leads to the entity registry", () => {
    const entidade = { id: "aaaaaaaa-0000-0000-0000-000000000000", deletedAt: null, name: "Prefeitura de Palmeira" };
    const registro = describeRegistro(linha("entity", entidade.id), entidade, SLUG);
    expect(registro.rotulo).toBe("Entity Prefeitura de Palmeira");
    expect(registro.caminho).toBe("/quality/settings/entities");
  });

  test("user and member show name and email and lead to the workspace members", () => {
    const pessoa = {
      id: "bbbbbbbb-0000-0000-0000-000000000000",
      deletedAt: null,
      displayName: "Mateus",
      firstName: "Mateus",
      lastName: "Seiboth",
      email: "mateus@quality.com.br",
    };
    for (const tipo of ["user", "member"]) {
      const registro = describeRegistro(linha(tipo, pessoa.id), pessoa, SLUG);
      expect(registro.rotulo).toContain("Mateus Seiboth");
      expect(registro.rotulo).toContain("mateus@quality.com.br");
      expect(registro.caminho).toBe("/quality/settings/members");
    }
  });

  test("a technical visit opens the visit itself, with number and entity in the label", () => {
    const visita = {
      id: "cccccccc-0000-0000-0000-000000000000",
      deletedAt: null,
      visitNumber: "45-2026",
      entity: { name: "Prefeitura de Palmeira" },
    };
    const registro = describeRegistro(linha("technical_visit", visita.id), visita, SLUG);
    expect(registro.rotulo).toBe("Technical visit 45-2026 (Prefeitura de Palmeira)");
    expect(registro.caminho).toBe(`/quality/visits/${visita.id}`);
  });

  test("a system page opens inside the system; a workspace page opens in the wiki", () => {
    const id = "dddddddd-0000-0000-0000-000000000000";
    const doSistema = {
      id,
      deletedAt: null,
      name: "Manual do IPTU",
      isGlobal: false,
      projects: [{ projectId: "22222222-2222-2222-2222-222222222222" }],
    };
    expect(describeRegistro(linha("page", id), doSistema, SLUG).caminho).toBe(
      `/quality/projects/22222222-2222-2222-2222-222222222222/pages/${id}`
    );

    const doEspaco = { id, deletedAt: null, name: "Manual do IPTU", isGlobal: true, projects: [] };
    const registro = describeRegistro(linha("page", id), doEspaco, SLUG);
    expect(registro.rotulo).toBe("Page Manual do IPTU");
    expect(registro.caminho).toBe(`/quality/wiki/${id}`);
  });

  test("a resume shows the candidate and the position", () => {
    const curriculo = { id: "eeeeeeee-0000-0000-0000-000000000000", name: "Ana Souza", position: "Suporte" };
    const registro = describeRegistro(linha("curriculo", curriculo.id), curriculo, SLUG);
    expect(registro.rotulo).toBe("Résumé Ana Souza (Suporte)");
    expect(registro.caminho).toBe("/quality/curriculos");
  });

  test("the ombudsman shows the complaint type and who sent it", () => {
    const manifestacao = { id: "ffffffff-0000-0000-0000-000000000000", kind: "reclamacao", name: "João" };
    const registro = describeRegistro(linha("ouvidoria", manifestacao.id), manifestacao, SLUG);
    expect(registro.rotulo).toBe("Ombudsman Complaint from João");
    expect(registro.caminho).toBe("/quality/ouvidoria");
  });

  test("the service uses the protocol stored in the record to open the conversation", () => {
    const id = "01010101-0000-0000-0000-000000000000";
    const comProtocolo = describeRegistro(
      linha("chat_session", id, { metadata: { protocolo: "2026-000123", canal: "whatsapp" } }),
      {},
      SLUG
    );
    expect(comProtocolo.rotulo).toBe("Conversation 2026-000123");
    expect(comProtocolo.caminho).toBe("/quality/chat-view/2026-000123");

    const semProtocolo = describeRegistro(linha("chat_session", id), {}, SLUG);
    expect(semProtocolo.caminho).toBeNull();
  });

  test("the trail itself leads to the audit screen", () => {
    const registro = describeRegistro(linha("audit_log", "02020202-0000-0000-0000-000000000000"), {}, SLUG);
    expect(registro.caminho).toBe("/quality/settings/auditoria");
  });

  test("a type the trail does not know yet stays readable, but without a link", () => {
    const registro = describeRegistro(linha("planilha_secreta", "03030303-0000-0000-0000-000000000000"), {}, SLUG);
    expect(registro.rotulo).toBe("planilha_secreta 03030303");
    expect(registro.caminho).toBeNull();
  });
});

describe("text and key rules", () => {
  test("no label uses an em dash: it is text the user reads on screen", () => {
    const amostras = [
      describeRegistro(linha("issue", "11111111-1111-1111-1111-111111111111"), null, SLUG),
      describeRegistro(linha("attachment", "99999999-9999-9999-9999-999999999999"), null, SLUG),
      describeRegistro(linha("audit_log", "02020202-0000-0000-0000-000000000000"), {}, SLUG),
    ];
    for (const { rotulo } of amostras) expect(rotulo).not.toContain("—");
  });

  test("the record key separates type and id, to group the load in a batch", () => {
    expect(chaveDoRegistro({ entity: "issue", entityId: "abc" })).toBe("issue:abc");
    expect(chaveDoRegistro({ entity: "intake", entityId: "abc" })).not.toBe(
      chaveDoRegistro({ entity: "issue", entityId: "abc" })
    );
  });
});
