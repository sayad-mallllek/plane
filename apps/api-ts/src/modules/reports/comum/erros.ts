/** Typed report errors: the API `errorHandler` reads `status`. */
export class RelatorioError extends Error {
  constructor(
    message: string,
    readonly status = 422
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ParametroDoRelatorioInvalidoError extends RelatorioError {
  constructor(message: string) {
    super(message, 400);
  }
}

/** Validates a closed-list parameter; absent means the default. */
export function requireOpcao<T extends string>(valor: unknown, opcoes: readonly T[], padrao: T, mensagem: string): T {
  if (valor === undefined || valor === null || valor === "") return padrao;
  if (opcoes.includes(valor as T)) return valor as T;
  throw new ParametroDoRelatorioInvalidoError(mensagem);
}
