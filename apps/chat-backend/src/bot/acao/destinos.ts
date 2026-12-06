/**
 * Destinations of the bot "action" step (strategy map). Each declares the fields
 * the customer answers and what to do with them. The three today write to
 * api-ts via the internal route:
 *
 *  - `ouvidoria`: suggestion or complaint (the step's `tipo` parameter), with the
 *    CNPJ identifying the entity (legacy `zapi/menuOuvidoria.php`);
 *  - `curriculo`: "work with us", name, position and the PDF
 *    (legacy `zapi/menuEnviarCurriculo.php`);
 *  - `responsavel_email`: change of the email of the requester identified by
 *    phone (legacy `zapi/menuAtualizarEmail.php`).
 *
 * New destination = a new entry in this map; the engine does not change.
 */
import type { ApiTsClient, RespostaDaApi } from "@/bot/acao/api-ts";
import type { CampoDoDestino, Destino, ResultadoDoDestino } from "@/bot/acao/tipos";

export type DestinosDeps = {
  api: ApiTsClient;
  /** Content of the message file, or null when it cannot be downloaded. */
  readArquivo: (messageId: string) => Promise<Blob | null>;
};

const FALHA_PADRAO = "We could not register it right now. Please try again later.";
const NAO_E_PDF = "The file sent is not a PDF. Please send the résumé as a PDF.";
const EMAIL = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/;

const TIPOS_DE_OUVIDORIA = [
  { value: "sugestao", label: "Suggestion" },
  { value: "reclamacao", label: "Complaint" },
];
const NOME_DO_TIPO: Record<string, string> = { sugestao: "suggestion", reclamacao: "complaint" };

type ErroDaApi = { errors?: Array<{ path?: string; message?: string }>; detail?: string };

/**
 * API response → result for the customer. A rejected field goes back to the
 * bot field of the same meaning (`campoPorPath`), to be asked again.
 */
function readResultado(res: RespostaDaApi, sucesso: string, campoPorPath: Record<string, string>): ResultadoDoDestino {
  if (res.status >= 200 && res.status < 300) return { kind: "ok", message: sucesso };
  const erro = (res.body ?? {}) as ErroDaApi;
  const primeiro = erro.errors?.[0];
  const campo = primeiro?.path ? campoPorPath[primeiro.path] : undefined;
  if (campo && primeiro?.message) return { kind: "campo", campo, message: primeiro.message };
  return { kind: "falha", message: FALHA_PADRAO };
}

const campoNome: CampoDoDestino = {
  key: "nome",
  label: "Name",
  prompt: "What is your name?",
  kind: "text",
  prefill: (s) => s.clientName?.trim() || null,
  validate: ({ texto }) => (texto ? null : "Enter your name."),
};

export function createDestinos({ api, readArquivo }: DestinosDeps): Record<string, Destino> {
  const ouvidoria: Destino = {
    key: "ouvidoria",
    label: "Ombudsman (suggestion or complaint)",
    params: [{ key: "tipo", label: "Type", options: TIPOS_DE_OUVIDORIA }],
    campos: [
      {
        key: "cnpj",
        label: "Entity CNPJ",
        prompt: "Enter the entity's CNPJ, numbers only.",
        kind: "text",
        validate: ({ texto }) => (texto.replace(/\D/g, "").length === 14 ? null : "Enter the CNPJ with 14 digits."),
      },
      campoNome,
      {
        key: "mensagem",
        label: "Message",
        prompt: "Write your message in a single message.",
        kind: "text",
        validate: ({ texto }) => (texto ? null : "Write the message."),
      },
    ],
    async run({ sessao, params, respostas }) {
      const kind = NOME_DO_TIPO[params.tipo ?? ""] ? params.tipo! : "sugestao";
      const res = await api.postJson(sessao.workspaceId, "/ouvidoria/", {
        kind,
        cnpj: respostas.cnpj,
        name: respostas.nome,
        message: respostas.mensagem,
        phone: sessao.clientPhone,
        chat_session_id: sessao.id,
        protocol: sessao.protocol,
      });
      const sucesso = `Your ${NOME_DO_TIPO[kind]} has been registered. Thank you for contacting us.`;
      return readResultado(res, sucesso, { cnpj: "cnpj", name: "nome", message: "mensagem" });
    },
  };

  const curriculo: Destino = {
    key: "curriculo",
    label: "Work with us (résumé)",
    params: [],
    campos: [
      campoNome,
      {
        key: "vaga",
        label: "Position of interest",
        prompt: "Which position interests you?",
        kind: "text",
        validate: ({ texto }) => (texto ? null : "Enter the position of interest."),
      },
      {
        key: "arquivo",
        label: "Résumé as PDF",
        prompt: "Send your résumé as a PDF, in a single message.",
        kind: "file",
        validate: ({ arquivo }) => (arquivo?.mime?.startsWith("application/pdf") ? null : NAO_E_PDF),
      },
    ],
    async run({ sessao, respostas, arquivos }) {
      const anexo = arquivos.arquivo;
      const conteudo = anexo ? await readArquivo(anexo.messageId) : null;
      if (!anexo || !conteudo) {
        return { kind: "campo", campo: "arquivo", message: "We could not open the file. Please send the PDF again." };
      }
      const form = new FormData();
      form.append("name", respostas.nome ?? "");
      form.append("position", respostas.vaga ?? "");
      form.append("phone", sessao.clientPhone ?? "");
      form.append("chat_session_id", sessao.id);
      form.append("file", new File([conteudo], anexo.name || "curriculo.pdf", { type: "application/pdf" }));
      const res = await api.postForm(sessao.workspaceId, "/curriculos/", form);
      const sucesso =
        "Résumé received. Thank you for your interest. If a compatible position opens up, we will contact you.";
      return readResultado(res, sucesso, { name: "nome", position: "vaga", file: "arquivo" });
    },
  };

  const responsavelEmail: Destino = {
    key: "responsavel_email",
    label: "Update the requester email",
    params: [],
    campos: [
      {
        key: "email",
        label: "New email",
        prompt: "Enter your email in a single message.",
        kind: "text",
        validate: ({ texto }) => (EMAIL.test(texto) ? null : "Invalid email. Please check and send again."),
      },
    ],
    readImpedimento: (s) =>
      s.entityContactId
        ? null
        : "You do not have a registration with us yet. Ask the agent to register your name, email and entity.",
    async run({ sessao, respostas }) {
      const res = await api.postJson(sessao.workspaceId, "/responsavel-email/", {
        contact_id: sessao.entityContactId,
        email: respostas.email,
        session_id: sessao.id,
      });
      const novo = (res.body as { email?: string } | null)?.email ?? respostas.email?.toLowerCase();
      return readResultado(res, `Email updated to ${novo}.`, { email: "email" });
    },
  };

  return { ouvidoria, curriculo, responsavel_email: responsavelEmail };
}
