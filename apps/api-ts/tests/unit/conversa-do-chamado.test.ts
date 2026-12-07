/**
 * A completed or cancelled ticket notifies the chat, which closes the conversation that
 * originated it (conversation or call). The notice never breaks the move: the
 * ticket has already changed stage when it goes out. No database: `fetch` is injected.
 */
import { describe, expect, it } from "bun:test";
import { sendChamadoFechadoAoChat } from "@utils/conversa-do-chamado";

type Chamada = { url: string; init: RequestInit };

function buildBuscar(resposta: () => Promise<Response> = async () => Response.json({ encerradas: 1 })) {
  const chamadas: Chamada[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return resposta();
  }) as unknown as typeof fetch;
  return { chamadas, buscar };
}

const OPCOES = { chatUrl: "http://chat.local", token: "segredo" };

describe("sendChamadoFechadoAoChat", () => {
  it.each(["completed", "cancelled"])("notifies the chat when the ticket enters %s", async (grupo) => {
    const { chamadas, buscar } = buildBuscar();

    await sendChamadoFechadoAoChat({ issueId: "issue-1", grupo, autorId: "user-1" }, { ...OPCOES, buscar });

    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]!.url).toBe("http://chat.local/internal/chamados/issue-1/fechado/");
    expect(chamadas[0]!.init.method).toBe("POST");
    expect(new Headers(chamadas[0]!.init.headers).get("x-service-token")).toBe("segredo");
    expect(JSON.parse(String(chamadas[0]!.init.body))).toEqual({ grupo, closed_by: "user-1" });
  });

  it.each(["backlog", "unstarted", "started", "triage"])(
    "does not call the chat when the ticket goes to %s",
    async (grupo) => {
      const { chamadas, buscar } = buildBuscar();

      await sendChamadoFechadoAoChat({ issueId: "issue-1", grupo, autorId: null }, { ...OPCOES, buscar });

      expect(chamadas).toHaveLength(0);
    }
  );

  it("without the service secret there is no integration and nothing is called", async () => {
    const { chamadas, buscar } = buildBuscar();

    await sendChamadoFechadoAoChat(
      { issueId: "issue-1", grupo: "completed", autorId: null },
      { chatUrl: "http://chat.local", token: undefined, buscar }
    );

    expect(chamadas).toHaveLength(0);
  });

  it("chat being down does not break the ticket move", async () => {
    const { buscar } = buildBuscar(() => Promise.reject(new Error("ECONNREFUSED")));

    await expect(
      sendChamadoFechadoAoChat({ issueId: "issue-1", grupo: "completed", autorId: null }, { ...OPCOES, buscar })
    ).resolves.toBeUndefined();
  });
});
