/**
 * Typed errors for the agent tools. The route translates via `instanceof`
 * (status, message and rejected fields), never by the text.
 */

import type { CampoComErro, Resultado } from "@/ligacoes/payload";

export class AtendenteError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly errors: CampoComErro[] = [],
    readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NaoAutenticadoError extends AtendenteError {
  constructor() {
    super("Not authenticated.", 401);
  }
}

export class SemPermissaoError extends AtendenteError {
  constructor() {
    super("You do not have permission for this action in the chat.", 403);
  }
}

export class CamposInvalidosError extends AtendenteError {
  constructor(errors: CampoComErro[]) {
    super("Confira os campos destacados.", 400, errors);
  }
}

/** The data read, or 400 with the rejected fields. */
export const requireValid = <T>(r: Resultado<T>): T => {
  if (r.ok) return r.data;
  throw new CamposInvalidosError(r.errors);
};

export class AtendimentoNaoEncontradoError extends AtendenteError {
  constructor() {
    super("Conversation not found.", 404);
  }
}

export class FraseNaoEncontradaError extends AtendenteError {
  constructor() {
    super("Phrase not found.", 404);
  }
}

export class ConversaJaAbertaError extends AtendenteError {
  constructor(sessionId: string) {
    super("There is already an open conversation with this number.", 409, [], { session_id: sessionId });
  }
}
