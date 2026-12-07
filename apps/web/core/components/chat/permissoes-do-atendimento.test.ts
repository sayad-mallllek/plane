/**
 * Which buttons and tabs of the service screen appear, by the set of actions the
 * person has in the matrix (the same ones the chat-backend checks on each route).
 * Pure rule: the screen only hides; the server is what blocks.
 */
import { describe, expect, it } from "bun:test";
import {
  ACAO_DO_CHAT,
  buildAbasDaConfiguracao,
  buildPermissoesDoAtendimento,
} from "@/components/chat/permissoes-do-atendimento";

const withAcoes =
  (...acoes: string[]) =>
  (acao: string) =>
    acoes.includes(acao);

describe("buildPermissoesDoAtendimento", () => {
  it("without any action, no management button nor conversation-cycle button", () => {
    expect(buildPermissoesDoAtendimento(withAcoes())).toEqual({
      canTransferir: false,
      canPausar: false,
      canEncerrar: false,
      canAbrirChamado: false,
      canVerTodas: false,
      canVerFila: false,
      canVerRelatorios: false,
      canVerAvaliacao: false,
      hasConfiguracao: false,
    });
  });

  it("each button follows its action", () => {
    const casos: Array<[string, keyof ReturnType<typeof buildPermissoesDoAtendimento>]> = [
      [ACAO_DO_CHAT.TRANSFERIR, "canTransferir"],
      [ACAO_DO_CHAT.PAUSAR, "canPausar"],
      [ACAO_DO_CHAT.ENCERRAR, "canEncerrar"],
      [ACAO_DO_CHAT.ABRIR_CHAMADO, "canAbrirChamado"],
      [ACAO_DO_CHAT.VER_TODAS, "canVerTodas"],
      [ACAO_DO_CHAT.VER_FILA, "canVerFila"],
      [ACAO_DO_CHAT.RELATORIOS, "canVerRelatorios"],
      [ACAO_DO_CHAT.VER_AVALIACAO, "canVerAvaliacao"],
    ];
    for (const [acao, botao] of casos) {
      const permissoes = buildPermissoesDoAtendimento(withAcoes(acao));
      expect(permissoes[botao]).toBe(true);
      const ligados = Object.entries(permissoes)
        .filter(([, ligado]) => ligado)
        .map(([nome]) => nome);
      expect(ligados.filter((nome) => nome !== "hasConfiguracao")).toEqual([botao]);
    }
  });

  it("configuring the chat does not show the customer rating: it has its own action", () => {
    expect(buildPermissoesDoAtendimento(withAcoes(ACAO_DO_CHAT.CONFIGURAR)).canVerAvaliacao).toBe(false);
    expect(ACAO_DO_CHAT.VER_AVALIACAO).toBe("chat.ver_avaliacao");
  });

  it("the gear appears for whoever configures or edits the workspace phrases", () => {
    expect(buildPermissoesDoAtendimento(withAcoes(ACAO_DO_CHAT.CONFIGURAR)).hasConfiguracao).toBe(true);
    expect(buildPermissoesDoAtendimento(withAcoes(ACAO_DO_CHAT.FRASES_DO_ESPACO)).hasConfiguracao).toBe(true);
    expect(buildPermissoesDoAtendimento(withAcoes(ACAO_DO_CHAT.ATENDER)).hasConfiguracao).toBe(false);
  });
});

describe("buildAbasDaConfiguracao", () => {
  const chaves = (can: (acao: string) => boolean) => buildAbasDaConfiguracao(can).map((a) => a.key);

  it("whoever configures sees all tabs, except phrases if they do not edit them", () => {
    expect(chaves(withAcoes(ACAO_DO_CHAT.CONFIGURAR))).toEqual([
      "messages",
      "menu",
      "queues",
      "flows",
      "schedules",
      "encerramento",
      "attendants",
      "provider",
      "telefonia",
    ]);
  });

  it("whoever only edits the workspace phrases sees only the phrases tab", () => {
    expect(chaves(withAcoes(ACAO_DO_CHAT.FRASES_DO_ESPACO))).toEqual(["frases"]);
  });

  it("with both, the phrases come after closing, as before", () => {
    expect(chaves(withAcoes(ACAO_DO_CHAT.CONFIGURAR, ACAO_DO_CHAT.FRASES_DO_ESPACO))).toEqual([
      "messages",
      "menu",
      "queues",
      "flows",
      "schedules",
      "encerramento",
      "frases",
      "attendants",
      "provider",
      "telefonia",
    ]);
  });
});
