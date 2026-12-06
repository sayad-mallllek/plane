/**
 * Name of the workspace requests in the menu, the page title and the breadcrumb.
 * Client's request (10/23/2026): whoever triages (`intake.review`) sees "Triage"; whoever
 * only opens requests sees "Request". Returns the translation key.
 */
type TCan = (action: string) => boolean;

export const ROTULO_DA_TRIAGEM = {
  triagem: "sidebar.global_intake",
  solicitacao: "sidebar.global_intake_requester",
} as const;

export const readRotuloDaTriagem = (can: TCan): string =>
  can("intake.review") ? ROTULO_DA_TRIAGEM.triagem : ROTULO_DA_TRIAGEM.solicitacao;
