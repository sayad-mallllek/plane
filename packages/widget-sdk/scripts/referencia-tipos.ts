/**
 * Format of `referencia.json`, the SDK reference generated from the code by
 * `scripts/gerar-referencia.ts`. The web developer page reads this
 * file; changing the format here requires changing the page too.
 */

export type TParametroDaReferencia = { nome: string; tipo: string; opcional: boolean; descricao: string };

export type TFuncaoDaReferencia = {
  nome: string;
  descricao: string;
  assinatura: string;
  parametros: TParametroDaReferencia[];
  retorno: { tipo: string; descricao: string };
  exemplo: string;
  /** Manifest permission the call requires; empty when it requires none. */
  permissao: string;
};

export type TApiDaReferencia = {
  nome: string;
  descricao: string;
  permissao: string;
  metodos: TFuncaoDaReferencia[];
};

export type TCampoDaReferencia = { nome: string; tipo: string; obrigatorio: boolean; descricao: string };

export type TTipoDaReferencia = {
  nome: string;
  descricao: string;
  /** `interface X<T>` ou `type X = ...`. */
  definicao: string;
  campos: TCampoDaReferencia[];
  /** Accepted values, when the type is a union of literals. */
  valores: string[];
};

export type TConstanteDaReferencia = {
  nome: string;
  descricao: string;
  campos: TCampoDaReferencia[];
  valor: unknown;
};

export type TReferencia = {
  pacote: {
    nome: string;
    versao: string;
    descricao: string;
    /** Git URL of the repository (`repository.url` field of package.json). */
    repositorio: string;
    /** Package folder within the repository. */
    diretorio: string;
  };
  /** All public exports of the package, in alphabetical order. */
  exports: string[];
  funcoes: TFuncaoDaReferencia[];
  hooks: TFuncaoDaReferencia[];
  apis: TApiDaReferencia[];
  tipos: TTipoDaReferencia[];
  constantes: TConstanteDaReferencia[];
  manifesto: { descricao: string; campos: TCampoDaReferencia[]; exemplo: string };
  permissoes: Array<{ chave: string; libera: string; usadaPor: string[] }>;
  cicloDeVida: Array<{ etapa: string; descricao: string }>;
  eventos: Array<{ nome: string; origem: string; payload: string; descricao: string }>;
  erros: Array<{ status: number; quando: string }>;
  limites: Array<{ nome: string; valor: number | string; descricao: string }>;
};
