/**
 * Pure rules for the home page widget grid preferences.
 *
 * Each person stores, per workspace, `{chave, ordem, tamanho, ligado}` for each
 * widget in `workspace_user_properties.display_filters.home_widgets`. The API does not
 * know the catalog (native widgets live in the screen and installed ones in the
 * marketplace): it guarantees the SHAPE of what is stored; dropping a widget that
 * no longer exists and appending the new one at the end is the screen's rule.
 *
 * Old format (`display_filters.widget_preferences`, an object
 * `{ [chave]: { is_enabled, sort_order } }` with the HIGHEST `sort_order` first) is
 * read and converted; the next save writes the new format and deletes the old one.
 */
import type { FieldErrorItem, HttpError } from "@utils/field-error";
import { isTamanhoDeWidget, type TamanhoDeWidget } from "@utils/tamanho-de-widget";

export type PreferenciaDeWidget = {
  chave: string;
  ordem: number;
  /** `null` = the widget's default size (came from the old format or from a value that no longer exists). */
  tamanho: TamanhoDeWidget | null;
  ligado: boolean;
};

export const CHAVE_NOVA = "home_widgets";
export const CHAVE_ANTIGA = "widget_preferences";
export const LIMITE_DE_WIDGETS = 100;

/** Native in snake_case (`mural`, `meus_chamados`) or installed from the marketplace (`widget:<id>`). */
const FORMATO_DA_CHAVE = /^(?:[a-z0-9_]{1,64}|widget:[A-Za-z0-9-]{1,64})$/;

type Registro = Record<string, unknown>;

const isRegistro = (valor: unknown): valor is Registro =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);

const isChaveDeWidget = (valor: unknown): valor is string => typeof valor === "string" && FORMATO_DA_CHAVE.test(valor);

const isOrdem = (valor: unknown): valor is number => Number.isInteger(valor) && (valor as number) >= 0;

/** Orders by the requested order, drops repeated keys (the first stays) and renumbers from zero. */
const withOrdemCorrida = (itens: PreferenciaDeWidget[]): PreferenciaDeWidget[] =>
  itens
    .toSorted((a, b) => a.ordem - b.ordem)
    .filter((item, indice, todos) => todos.findIndex((outro) => outro.chave === item.chave) === indice)
    .map(({ chave, tamanho, ligado }, ordem) => ({ chave, ordem, tamanho, ligado }));

const readItemNovo = (item: unknown, indice: number): PreferenciaDeWidget[] => {
  if (!isRegistro(item) || typeof item.chave !== "string" || !item.chave) return [];
  return [
    {
      chave: item.chave,
      ordem: Number.isFinite(item.ordem) ? (item.ordem as number) : indice,
      tamanho: isTamanhoDeWidget(item.tamanho) ? item.tamanho : null,
      ligado: typeof item.ligado === "boolean" ? item.ligado : true,
    },
  ];
};

const readFormatoNovo = (filtros: Registro): PreferenciaDeWidget[] | null => {
  const salvos = filtros[CHAVE_NOVA];
  if (!Array.isArray(salvos)) return null;
  return withOrdemCorrida(salvos.flatMap(readItemNovo));
};

const readFormatoAntigo = (filtros: Registro): PreferenciaDeWidget[] | null => {
  const antigos = filtros[CHAVE_ANTIGA];
  if (!isRegistro(antigos)) return null;
  const itens = Object.entries(antigos).map(([chave, valor]) => {
    const antigo = isRegistro(valor) ? valor : {};
    return {
      chave,
      sortOrder: Number.isFinite(antigo.sort_order) ? (antigo.sort_order as number) : 0,
      ligado: antigo.is_enabled !== false,
    };
  });
  // The old store sorted by `sort_order` DESCENDING: the largest came first.
  return itens
    .toSorted((a, b) => b.sortOrder - a.sortOrder)
    .map(({ chave, ligado }, ordem) => ({ chave, ordem, tamanho: null, ligado }));
};

/** The new format wins; without it, the old one is converted; with neither, the screen uses the default layout. */
const LEITORES = [readFormatoNovo, readFormatoAntigo];

export const readPreferenciasSalvas = (displayFilters: unknown): PreferenciaDeWidget[] => {
  const filtros = isRegistro(displayFilters) ? displayFilters : {};
  for (const ler of LEITORES) {
    const lido = ler(filtros);
    if (lido) return lido;
  }
  return [];
};

const MENSAGENS = {
  lista: "Send the list of widgets.",
  chave: "Invalid widget key.",
  repetida: "This widget is already in the list.",
  ordem: "Enter the widget position.",
  tamanho: "Choose a size: 1/3, 1/2, 2/3 or full.",
  ligado: "Say whether the widget is turned on.",
  geral: "Review the home page widgets.",
} as const;

const recusar = (errors: FieldErrorItem[]): never => {
  throw { status: 400, message: MENSAGENS.geral, errors } satisfies HttpError;
};

type Checagem = {
  campo: keyof PreferenciaDeWidget;
  mensagem: string;
  isInvalido: (item: Registro, isRepetida: boolean) => boolean;
};

/** One line per rule: what makes the field invalid and the message that comes back on it. */
const CHECAGENS: Checagem[] = [
  { campo: "chave", mensagem: MENSAGENS.chave, isInvalido: (item) => !isChaveDeWidget(item.chave) },
  { campo: "chave", mensagem: MENSAGENS.repetida, isInvalido: (_item, isRepetida) => isRepetida },
  { campo: "ordem", mensagem: MENSAGENS.ordem, isInvalido: (item) => !isOrdem(item.ordem) },
  { campo: "tamanho", mensagem: MENSAGENS.tamanho, isInvalido: (item) => !isTamanhoDeWidget(item.tamanho) },
  { campo: "ligado", mensagem: MENSAGENS.ligado, isInvalido: (item) => typeof item.ligado !== "boolean" },
];

const validateItem = (item: unknown, indice: number, vistas: Set<string>): FieldErrorItem[] => {
  const registro = isRegistro(item) ? item : {};
  const isRepetida = isChaveDeWidget(registro.chave) && vistas.has(registro.chave);
  if (isChaveDeWidget(registro.chave)) vistas.add(registro.chave);
  return CHECAGENS.filter((checagem) => checagem.isInvalido(registro, isRepetida)).map((checagem) => ({
    path: `widgets[${indice}].${checagem.campo}`,
    message: checagem.mensagem,
  }));
};

/** Validates the `{ widgets: [...] }` body sent by the screen; each rejection comes back on the item path. */
export const parsePreferencias = (corpo: unknown): PreferenciaDeWidget[] => {
  const widgets = isRegistro(corpo) ? corpo.widgets : undefined;
  if (!Array.isArray(widgets) || widgets.length > LIMITE_DE_WIDGETS) {
    return recusar([{ path: "widgets", message: MENSAGENS.lista }]);
  }
  const vistas = new Set<string>();
  const erros = widgets.flatMap((item, indice) => validateItem(item, indice, vistas));
  if (erros.length) return recusar(erros);
  return withOrdemCorrida(
    (widgets as PreferenciaDeWidget[]).map(({ chave, ordem, tamanho, ligado }) => ({ chave, ordem, tamanho, ligado }))
  );
};

/** Stored JSON: the rest of the preferences stay, the old format goes and the new one comes in. */
export const buildDisplayFilters = (existente: unknown, widgets: PreferenciaDeWidget[]): Registro => {
  const { [CHAVE_ANTIGA]: _antigo, ...resto } = isRegistro(existente) ? existente : {};
  return { ...resto, [CHAVE_NOVA]: widgets };
};
