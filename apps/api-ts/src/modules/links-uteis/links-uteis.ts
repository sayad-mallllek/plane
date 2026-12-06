/**
 * Catalog of the addresses the team shares with clients, candidates and the TV.
 *
 * Relative PATH only, never a full address: the screen builds the link with the
 * origin it is open from. Storing the address here would make the team copy
 * "localhost" and send the client a link that does not open.
 *
 * One subject = one strategy. A new subject is one more entry in `GRUPOS`.
 * Pure: `links-uteis.service.ts` discovers the configuration.
 */
import { PAINEIS_DA_CHAVE, TITULO_DO_PAINEL } from "@modules/painel-tv/chaves/chave";

/** A piece the person fills in (or picks) before copying the link. */
export type TCampoDoLink = {
  rotulo: string;
  exemplo: string;
  /** The link is `prefix + value + suffix`; the screen takes care of escaping the value. */
  prefixo: string;
  sufixo: string;
  /** Empty = free field. */
  opcoes: { valor: string; rotulo: string }[];
};

export type TCartaoDeLink = {
  chave: string;
  titulo: string;
  /** What it is for, in one line. */
  descricao: string;
  /** Who can use the address. */
  quemUsa: string;
  /** Ready link. Empty when the card asks for a field or carries a warning. */
  caminho: string;
  campo: TCampoDoLink | null;
  /** Missing configuration. With a warning there is no link, so nobody copies something dead. */
  aviso: string | null;
};

export type TGrupoDeLinks = { chave: string; titulo: string; cartoes: TCartaoDeLink[] };

export type TContextoDosLinks = {
  slug: string;
  isInscricaoAberta: boolean;
  isChatLigado: boolean;
  canConfigurarChat: boolean;
  isAdminDaInstancia: boolean;
  sistemas: { identifier: string; name: string }[];
};

type Contexto = TContextoDosLinks;

type GrupoStrategy = {
  chave: string;
  titulo: string;
  isVisivel: (contexto: Contexto) => boolean;
  buildCartoes: (contexto: Contexto) => TCartaoDeLink[];
};

const TODOS = () => true;

/** Ready card, with link. */
const cartaoComLink = (base: Omit<TCartaoDeLink, "caminho" | "campo" | "aviso">, caminho: string): TCartaoDeLink => ({
  ...base,
  caminho,
  campo: null,
  aviso: null,
});

/** Card that only becomes a link after the person picks a value. */
const cartaoComCampo = (
  base: Omit<TCartaoDeLink, "caminho" | "campo" | "aviso">,
  campo: TCampoDoLink
): TCartaoDeLink => ({ ...base, caminho: "", campo, aviso: null });

/** Card without link: configuration is missing, and saying so is worth more than a dead link. */
const cartaoComAviso = (base: Omit<TCartaoDeLink, "caminho" | "campo" | "aviso">, aviso: string): TCartaoDeLink => ({
  ...base,
  caminho: "",
  campo: null,
  aviso,
});

// ── For the client ──────────────────────────────────────────────────────────

const PORTAL = {
  chave: "portal",
  titulo: "Client portal",
  descricao: "Where the client opens a request and tracks the ones already opened.",
  quemUsa: "Client with a portal account.",
};

const buildPortal = (contexto: Contexto) => cartaoComLink(PORTAL, `/portal?workspace=${contexto.slug}`);

const CHAT_DO_CLIENTE = {
  chave: "chat-do-cliente",
  titulo: "Client chat",
  descricao: "Support window to open in the browser or embed in the client system.",
  quemUsa: "Anyone at the client, without a password.",
};

/** The first blocker found becomes the chat card warning. */
const IMPEDIMENTOS_DO_CHAT: { when: (contexto: Contexto) => boolean; aviso: string }[] = [
  {
    when: (contexto) => !contexto.isChatLigado,
    aviso: "Chat support is turned off. Turn it on in Settings, Support (Chat).",
  },
  {
    when: (contexto) => contexto.sistemas.length === 0,
    aviso: "Register a system in the workspace to generate the chat link.",
  },
];

const readImpedimentoDoChat = (contexto: Contexto) =>
  IMPEDIMENTOS_DO_CHAT.find((impedimento) => impedimento.when(contexto))?.aviso ?? null;

function buildChatDoCliente(contexto: Contexto): TCartaoDeLink {
  const aviso = readImpedimentoDoChat(contexto);
  if (aviso) return cartaoComAviso(CHAT_DO_CLIENTE, aviso);
  return cartaoComCampo(CHAT_DO_CLIENTE, {
    rotulo: "System",
    exemplo: contexto.sistemas[0]!.identifier,
    prefixo: `/chat-api/client?workspace=${contexto.slug}&system=`,
    sufixo: "",
    opcoes: contexto.sistemas.map((s) => ({ valor: s.identifier, rotulo: s.name })),
  });
}

// ── Para candidato ──────────────────────────────────────────────────────────

const TRABALHE_CONOSCO = {
  chave: "trabalhe-conosco",
  titulo: "Work with us",
  descricao: "Public page where the candidate submits the résumé.",
  quemUsa: "Candidate, without registration.",
};

const AVISO_INSCRICAO_FECHADA = "Applications are turned off. To receive résumés, turn them on in the Résumés screen.";

const buildTrabalheConosco = (contexto: Contexto): TCartaoDeLink =>
  contexto.isInscricaoAberta
    ? cartaoComLink(TRABALHE_CONOSCO, `/trabalhe-conosco?workspace=${contexto.slug}`)
    : cartaoComAviso(TRABALHE_CONOSCO, AVISO_INSCRICAO_FECHADA);

// ── TV panels ───────────────────────────────────────────────────────────

/**
 * One card per department the panel actually serves. The list comes from the panel
 * catalog, so a new department shows up here on its own and a department that does not exist never
 * becomes a link.
 */
const buildPaineis = (contexto: Contexto): TCartaoDeLink[] =>
  PAINEIS_DA_CHAVE.map((painel) =>
    cartaoComLink(
      {
        chave: `painel-${painel}`,
        titulo: TITULO_DO_PAINEL[painel],
        descricao: "To leave open on the room TV. Opens with your account, or with the panel key.",
        quemUsa: "Anyone in the workspace, with login, or the TV with the panel key.",
      },
      `/${contexto.slug}/painel/${painel}`
    )
  );

// ── Integrations ─────────────────────────────────────────────────────────

const buildZapiWebhook = (contexto: Contexto) =>
  cartaoComLink(
    {
      chave: "zapi-webhook",
      titulo: "Z-API webhook",
      descricao: "Address that Z-API calls on each WhatsApp message.",
      quemUsa: "Whoever administers the chat. Paste in the Z-API panel, along with the provider token.",
    },
    `/chat-api/providers/zapi/webhook/${contexto.slug}/`
  );

const buildFreePbxLigacoes = (contexto: Contexto) =>
  cartaoComLink(
    {
      chave: "freepbx-ligacoes",
      titulo: "FreePBX calls",
      descricao: "Address that FreePBX calls on each incoming call.",
      quemUsa: "Whoever administers the chat. Paste in the PBX, along with the service token.",
    },
    `/chat-api/workspaces/${contexto.slug}/telefonia/ligacoes/`
  );

// ── Useful internals ──────────────────────────────────────────────────────

const buildTranscricao = (contexto: Contexto) =>
  cartaoComCampo(
    {
      chave: "transcricao",
      titulo: "Transcript of a conversation",
      descricao: "Entire conversation, by protocol number.",
      quemUsa: "Workspace team, with login.",
    },
    {
      rotulo: "Protocol",
      exemplo: "20260922-0007",
      prefixo: `/${contexto.slug}/chat-view/`,
      sufixo: "",
      opcoes: [],
    }
  );

const buildGodMode = () =>
  cartaoComLink(
    {
      chave: "god-mode",
      titulo: "God mode",
      descricao: "Instance administration, outside the workspace.",
      quemUsa: "Instance administrator.",
    },
    "/god-mode/"
  );

// ── The catalog ──────────────────────────────────────────────────────────

const GRUPOS: GrupoStrategy[] = [
  {
    chave: "cliente",
    titulo: "For the client",
    isVisivel: TODOS,
    buildCartoes: (contexto) => [buildPortal(contexto), buildChatDoCliente(contexto)],
  },
  {
    chave: "candidato",
    titulo: "For candidates",
    isVisivel: TODOS,
    buildCartoes: (contexto) => [buildTrabalheConosco(contexto)],
  },
  {
    chave: "paineis",
    titulo: "TV panels",
    isVisivel: TODOS,
    buildCartoes: buildPaineis,
  },
  {
    chave: "integracoes",
    titulo: "Integrations",
    isVisivel: (contexto) => contexto.canConfigurarChat,
    buildCartoes: (contexto) => [buildZapiWebhook(contexto), buildFreePbxLigacoes(contexto)],
  },
  {
    chave: "internos",
    titulo: "Useful internals",
    isVisivel: TODOS,
    buildCartoes: (contexto) => [buildTranscricao(contexto), ...(contexto.isAdminDaInstancia ? [buildGodMode()] : [])],
  },
];

/** Groups this person sees, already with the cards built. An empty group does not come back. */
export function buildLinksUteis(contexto: TContextoDosLinks): TGrupoDeLinks[] {
  return GRUPOS.filter((grupo) => grupo.isVisivel(contexto))
    .map((grupo) => ({ chave: grupo.chave, titulo: grupo.titulo, cartoes: grupo.buildCartoes(contexto) }))
    .filter((grupo) => grupo.cartoes.length > 0);
}
