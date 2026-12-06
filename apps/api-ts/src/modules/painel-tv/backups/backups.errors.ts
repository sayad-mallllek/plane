/** Rejections of the backups panel. The global handler decides the status by `status`. */

import { PainelError, type ErroDeCampo } from "@modules/painel-tv/chaves/chave.errors";

/** Rejected parameter: each item goes back to the filter FIELD on the screen. */
export class ValidacaoDoHistoricoError extends PainelError {
  constructor(readonly errors: ErroDeCampo[]) {
    super("Review the history filters.", 400);
  }
}

export class EntidadeDoBackupNaoEncontradaError extends PainelError {
  constructor() {
    super("Entity not found in this workspace.", 404);
  }
}
