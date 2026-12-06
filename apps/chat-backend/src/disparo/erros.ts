/**
 * Typed errors for bulk messaging. The route translates via `instanceof` (status,
 * message and rejected fields), never by the text.
 */

import type { CampoComErro, Resultado } from "@/ligacoes/payload";

export class DisparoError extends Error {
  constructor(
    message: string,
    readonly status = 422,
    readonly errors: CampoComErro[] = []
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotAutenticadoError extends DisparoError {
  constructor() {
    super("Not authenticated.", 401);
  }
}

export class WithoutPermissaoError extends DisparoError {
  constructor() {
    super("Your role does not allow this action.", 403);
  }
}

export class CamposInvalidosError extends DisparoError {
  constructor(errors: CampoComErro[]) {
    super("Check the highlighted fields.", 400, errors);
  }
}

/** The data read, or 400 with the rejected fields. */
export const requireValid = <T>(r: Resultado<T>): T => {
  if (r.ok) return r.data;
  throw new CamposInvalidosError(r.errors);
};

export class MensagemNaoEncontradaError extends DisparoError {
  constructor() {
    super("Message not found.", 404);
  }
}

export class ExecucaoNaoEncontradaError extends DisparoError {
  constructor() {
    super("Send not found.", 404);
  }
}

export class WithoutDestinatariosError extends DisparoError {
  constructor() {
    super("No recipients for the chosen filters.", 422);
  }
}

export class EnvioEmAndamentoError extends DisparoError {
  constructor() {
    super("This message is already being sent. Wait for it to finish or cancel the send.", 409);
  }
}

export class StatusWithoutImagemError extends DisparoError {
  constructor() {
    super("Only a message with an image can be published to Status.", 422);
  }
}

export class ProvedorIndisponivelError extends DisparoError {
  constructor() {
    super("WhatsApp not configured or disabled.", 422);
  }
}

export class ArquivoIndisponivelError extends DisparoError {
  constructor() {
    super("The message file was not found. Attach it again.", 422);
  }
}
