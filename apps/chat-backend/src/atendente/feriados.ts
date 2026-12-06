/**
 * Support holiday calendar (Hours tab). On a holiday the company
 * is out of hours the whole day, with business hours registered or not.
 * A recurring holiday applies every year on the same day and month (Christmas, Tiradentes).
 *
 * Stored in `chat_bot_config.holidays` as `[{ date, label, recorrente }]`.
 * Pure: validation and the question "is today a holiday?".
 */

import { asCorpo, erro, readText, type CampoComErro, type Resultado } from "@/ligacoes/payload";

export type Feriado = { date: string; label: string; recorrente: boolean };

const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
const LIMITE_DA_DESCRICAO = 120;

/** YYYY-MM-DD of a day that exists (February 30 does not pass). */
function isDataValida(valor: unknown): valor is string {
  if (typeof valor !== "string" || !DATA.test(valor)) return false;
  const data = new Date(`${valor}T12:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}

function readLinha(bruto: unknown, i: number, vistas: Set<string>): { feriado: Feriado; errors: CampoComErro[] } {
  const linha = asCorpo(bruto);
  const label = readText(linha.label, LIMITE_DA_DESCRICAO) ?? "";
  const errors: CampoComErro[] = [];
  const dataValida = isDataValida(linha.date);
  if (!dataValida) errors.push(erro(`feriados[${i}].date`, "Enter a valid date."));
  if (dataValida && vistas.has(linha.date as string))
    errors.push(erro(`feriados[${i}].date`, "This date is already in the list."));
  if (!label) errors.push(erro(`feriados[${i}].label`, "Enter the holiday description."));
  if (dataValida) vistas.add(linha.date as string);
  return { feriado: { date: String(linha.date ?? ""), label, recorrente: linha.recorrente === true }, errors };
}

/** The list is REPLACED entirely on each save. */
export function parseFeriados(body: unknown): Resultado<Feriado[]> {
  const brutos = asCorpo(body).feriados;
  const vistas = new Set<string>();
  const linhas = (Array.isArray(brutos) ? brutos : []).map((bruto, i) => readLinha(bruto, i, vistas));
  const errors = linhas.flatMap((l) => l.errors);
  if (errors.length) return { ok: false, errors };
  return { ok: true, data: linhas.map((l) => l.feriado).toSorted((a, b) => a.date.localeCompare(b.date)) };
}

/** List stored in the database (JSON), tolerant: a broken row is ignored. */
export function readFeriadosGravados(raw: unknown): Feriado[] {
  return (Array.isArray(raw) ? raw : [])
    .map((bruto) => asCorpo(bruto))
    .filter((linha) => isDataValida(linha.date))
    .map((linha) => ({
      date: String(linha.date),
      label: String(linha.label ?? ""),
      recorrente: linha.recorrente === true,
    }));
}

const isMesmoDia = (feriado: Feriado, dataLocal: string): boolean =>
  feriado.recorrente ? feriado.date.slice(5) === dataLocal.slice(5) : feriado.date === dataLocal;

/** `dataLocal` is the day in the company time zone (`readDataLocal` from `@/atendente/fuso`). */
export const isFeriado = (feriados: Feriado[], dataLocal: string): boolean =>
  feriados.some((f) => isMesmoDia(f, dataLocal));
