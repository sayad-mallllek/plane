/**
 * Typed errors for calls. The route translates via `instanceof` (status + message
 * + rejected fields), never by the text.
 */

import type { CampoComErro, Resultado } from "@/ligacoes/payload";

export class LigacaoError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly errors: CampoComErro[] = []
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NaoAutenticadoError extends LigacaoError {
  constructor() {
    super("Not authenticated.", 401);
  }
}

export class TokenDeServicoInvalidoError extends LigacaoError {
  constructor() {
    super("Invalid service token.", 401);
  }
}

export class SemPermissaoError extends LigacaoError {
  constructor() {
    super("Your role does not allow this action.", 403);
  }
}

export class CamposInvalidosError extends LigacaoError {
  constructor(errors: CampoComErro[]) {
    super("Check the highlighted fields.", 400, errors);
  }
}

/** The data read, or 400 with the rejected fields. */
export const requireValid = <T>(r: Resultado<T>): T => {
  if (r.ok) return r.data;
  throw new CamposInvalidosError(r.errors);
};

export class LigacaoNaoEncontradaError extends LigacaoError {
  constructor() {
    super("Call not found.", 404);
  }
}

export class AtendimentoNaoEncontradoError extends LigacaoError {
  constructor() {
    super("Conversation not found.", 404);
  }
}

export class ChamadoNaoEncontradoError extends LigacaoError {
  constructor() {
    super("Ticket not found in this space.", 404);
  }
}

export class LigacaoDeOutraPessoaError extends LigacaoError {
  constructor() {
    super("This call is already with someone else.", 409);
  }
}

export class LigacaoEncerradaError extends LigacaoError {
  constructor() {
    super("This call has already been closed.", 409);
  }
}

export class LigacaoJaConcluidaError extends LigacaoError {
  constructor() {
    super("This call has already been completed.", 409);
  }
}
