/** Typed errors of the TV panels: the route decides the status by `instanceof`. */

export class PainelError extends Error {
  constructor(
    message: string,
    readonly status = 422
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** Missing, unknown, revoked or other-workspace key: it all amounts to the same. */
export class ChaveDePainelInvalidaError extends PainelError {
  constructor() {
    super("Invalid or revoked panel key.", 401);
  }
}

export class PainelNaoLiberadoError extends PainelError {
  constructor() {
    super("This key does not open this panel.", 403);
  }
}

export class MuitasRequisicoesDoPainelError extends PainelError {
  constructor() {
    super("Too many requests in a row. Wait a moment.", 429);
  }
}

export class ChaveDePainelNaoEncontradaError extends PainelError {
  constructor() {
    super("Key not found.", 404);
  }
}

export class PainelDesconhecidoError extends PainelError {
  constructor() {
    super("Unknown panel.", 404);
  }
}

export type ErroDeCampo = { path: string; message: string };

/** Body refused: each item goes back to the form field. */
export class ValidacaoDaChaveError extends PainelError {
  constructor(readonly errors: ErroDeCampo[]) {
    super("Review the key fields.", 400);
  }
}

/** Column configuration refused, field by field. */
export class ValidacaoDasColunasError extends PainelError {
  constructor(readonly errors: ErroDeCampo[]) {
    super("Review the panel columns.", 400);
  }
}
