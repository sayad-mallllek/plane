/**
 * "Useful links" catalog: which cards each person sees, the path of each
 * and the notice that replaces the link when configuration is missing. Pure, no database.
 */
import { describe, expect, it } from "bun:test";
import { buildLinksUteis, type TContextoDosLinks } from "@modules/links-uteis/links-uteis";
import { PAINEIS_DA_CHAVE } from "@modules/painel-tv/chaves/chave";

const CONTEXTO: TContextoDosLinks = {
  slug: "quality",
  isInscricaoAberta: true,
  isChatLigado: true,
  canConfigurarChat: false,
  isAdminDaInstancia: false,
  sistemas: [
    { identifier: "SIART", name: "SIART" },
    { identifier: "ALMOXA", name: "Almoxarifado" },
  ],
};

const contextoCom = (mudancas: Partial<TContextoDosLinks>) => ({ ...CONTEXTO, ...mudancas });

const grupos = (contexto: TContextoDosLinks) => buildLinksUteis(contexto);

const grupo = (contexto: TContextoDosLinks, chave: string) => grupos(contexto).find((g) => g.chave === chave);

const cartao = (contexto: TContextoDosLinks, chaveDoGrupo: string, chaveDoCartao: string) =>
  grupo(contexto, chaveDoGrupo)?.cartoes.find((c) => c.chave === chaveDoCartao);

describe("buildLinksUteis: the paths", () => {
  it("the client portal carries the workspace in the query", () => {
    expect(cartao(CONTEXTO, "cliente", "portal")).toMatchObject({
      titulo: "Client portal",
      caminho: "/portal?workspace=quality",
      aviso: null,
    });
  });

  it("the client chat asks for the system and offers the workspace systems", () => {
    const chat = cartao(CONTEXTO, "cliente", "chat-do-cliente");
    expect(chat?.aviso).toBeNull();
    expect(chat?.campo).toEqual({
      rotulo: "System",
      exemplo: "SIART",
      prefixo: "/chat-api/client?workspace=quality&system=",
      sufixo: "",
      opcoes: [
        { valor: "SIART", rotulo: "SIART" },
        { valor: "ALMOXA", rotulo: "Almoxarifado" },
      ],
    });
  });

  it("work with us carries the workspace in the query", () => {
    expect(cartao(CONTEXTO, "candidato", "trabalhe-conosco")).toMatchObject({
      caminho: "/trabalhe-conosco?workspace=quality",
      aviso: null,
    });
  });

  it("the transcript is built from the protocol", () => {
    expect(cartao(CONTEXTO, "internos", "transcricao")?.campo).toMatchObject({
      rotulo: "Protocol",
      prefixo: "/quality/chat-view/",
      sufixo: "",
      opcoes: [],
    });
  });

  it("every card says what it is for and who can use it", () => {
    const cartoes = grupos(contextoCom({ canConfigurarChat: true, isAdminDaInstancia: true })).flatMap(
      (g) => g.cartoes
    );
    expect(cartoes.length).toBeGreaterThan(0);
    for (const c of cartoes) {
      expect(c.descricao.length).toBeGreaterThan(0);
      expect(c.quemUsa.length).toBeGreaterThan(0);
    }
  });

  it("no screen text carries a dash", () => {
    const visiveis = grupos(contextoCom({ isChatLigado: false, isInscricaoAberta: false, sistemas: [] }));
    const textos = visiveis
      .map((g) => g.titulo)
      .concat(visiveis.flatMap((g) => g.cartoes).flatMap((c) => [c.titulo, c.descricao, c.quemUsa, c.aviso ?? ""]));
    expect(textos.filter((t) => t.includes("—"))).toEqual([]);
  });

  it("no path carries an origin: the link is built on the screen", () => {
    const caminhos = grupos(contextoCom({ canConfigurarChat: true, isAdminDaInstancia: true })).flatMap((g) =>
      g.cartoes.flatMap((c) => [c.caminho, c.campo?.prefixo ?? ""])
    );
    expect(caminhos.filter((c) => c.includes("http") || c.includes("localhost"))).toEqual([]);
  });
});

describe("buildLinksUteis: missing configuration becomes a notice, never a broken link", () => {
  it("applications turned off replace the work-with-us link with a notice", () => {
    const vaga = cartao(contextoCom({ isInscricaoAberta: false }), "candidato", "trabalhe-conosco");
    expect(vaga?.caminho).toBe("");
    expect(vaga?.aviso).toBe("Applications are turned off. To receive résumés, turn them on in the Résumés screen.");
  });

  it("chat turned off replaces the client chat link with a notice", () => {
    const chat = cartao(contextoCom({ isChatLigado: false }), "cliente", "chat-do-cliente");
    expect(chat?.campo).toBeNull();
    expect(chat?.aviso).toBe("Chat support is turned off. Turn it on in Settings, Support (Chat).");
  });

  it("a workspace with no registered system generates no chat link", () => {
    const chat = cartao(contextoCom({ sistemas: [] }), "cliente", "chat-do-cliente");
    expect(chat?.campo).toBeNull();
    expect(chat?.aviso).toBe("Register a system in the workspace to generate the chat link.");
  });

  it("the portal still works even with the chat turned off", () => {
    expect(cartao(contextoCom({ isChatLigado: false }), "cliente", "portal")?.aviso).toBeNull();
  });
});

describe("buildLinksUteis: who sees what", () => {
  it("a regular member sees neither integrations nor god mode", () => {
    expect(grupo(CONTEXTO, "integracoes")).toBeUndefined();
    expect(cartao(CONTEXTO, "internos", "god-mode")).toBeUndefined();
  });

  it("whoever administers the chat sees the Z-API webhook and the FreePBX route", () => {
    const comChat = contextoCom({ canConfigurarChat: true });
    expect(cartao(comChat, "integracoes", "zapi-webhook")?.caminho).toBe("/chat-api/providers/zapi/webhook/quality/");
    expect(cartao(comChat, "integracoes", "freepbx-ligacoes")?.caminho).toBe(
      "/chat-api/workspaces/quality/telefonia/ligacoes/"
    );
  });

  it("god mode only for the instance administrator", () => {
    expect(cartao(contextoCom({ isAdminDaInstancia: true }), "internos", "god-mode")?.caminho).toBe("/god-mode/");
  });
});

describe("buildLinksUteis: TV panels", () => {
  it("one card per panel that EXISTS, read from the panel catalog", () => {
    expect(grupo(CONTEXTO, "paineis")?.cartoes.map((c) => c.caminho)).toEqual(
      PAINEIS_DA_CHAVE.map((painel) => `/quality/painel/${painel}`)
    );
  });

  it("today's panels are the five TV ones, with the title of each", () => {
    expect(grupo(CONTEXTO, "paineis")?.cartoes.map((c) => [c.chave, c.titulo])).toEqual([
      ["painel-ti", "IT Panel"],
      ["painel-qualidade", "Quality Panel"],
      ["painel-atendimento", "Service Panel"],
      ["painel-mapa", "Ticket Map"],
      ["painel-backups", "Backups Panel"],
    ]);
  });
});
