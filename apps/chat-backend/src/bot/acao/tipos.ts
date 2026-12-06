/**
 * Contract of the "action" step of the bot flow and of the destinations it calls.
 *
 * A destination declares the fields it needs; the step collects each one from the
 * customer (skipping what is already known), validates and calls `run`. New destination =
 * a new object in the `destinos.ts` map; the bot engine does not change.
 */

/** What the engine knows about the conversation (subset of `chat_sessions`). */
export type SessaoDoRobo = {
  id: string;
  workspaceId: string;
  protocol: string;
  clientName: string | null;
  clientPhone: string | null;
  entityContactId: string | null;
};

/** File the customer sent in the message that answered the field. */
export type ArquivoDaMensagem = { messageId: string; mime: string | null; name: string | null };

export type RespostaDoCliente = { texto: string; arquivo: ArquivoDaMensagem | null };

export type CampoDoDestino = {
  key: string;
  label: string;
  /** Default question; the step can override it in `prompts[key]`. */
  prompt: string;
  kind: "text" | "file";
  /** Error message for the customer, or null when the answer is fine. */
  validate?: (resposta: RespostaDoCliente) => string | null;
  /** Value already known from the conversation (the name, for example): not asked. */
  prefill?: (sessao: SessaoDoRobo) => string | null;
};

export type ParamDoDestino = { key: string; label: string; options: Array<{ value: string; label: string }> };

export type ContextoDoDestino = {
  sessao: SessaoDoRobo;
  params: Record<string, string>;
  respostas: Record<string, string>;
  arquivos: Record<string, ArquivoDaMensagem>;
};

export type ResultadoDoDestino =
  | { kind: "ok"; message: string }
  | { kind: "campo"; campo: string; message: string }
  | { kind: "falha"; message: string };

export type Destino = {
  key: string;
  label: string;
  params: ParamDoDestino[];
  campos: CampoDoDestino[];
  /** When the destination does not apply to this conversation, the message for the customer. */
  readImpedimento?: (sessao: SessaoDoRobo) => string | null;
  run: (ctx: ContextoDoDestino) => Promise<ResultadoDoDestino>;
};

/** The step stored in `chat_bot_flows.steps`. */
export type AcaoStep = {
  type: "action";
  destino: string;
  params?: Record<string, string>;
  prompts?: Record<string, string>;
};
