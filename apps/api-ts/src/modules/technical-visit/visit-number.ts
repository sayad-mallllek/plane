/**
 * Visit number in the service desk format: `N-AAAA`, with N restarting every year.
 *
 * The visit's OWN generator. Ticket numbering is another rule and lives
 * elsewhere; do not mix the two.
 */
import { dataLocal } from "@utils/prazo";

const NUMERO_DA_VISITA = /^(\d+)-(\d{4})$/;

export const formatVisitNumber = (sequencial: number, ano: number): string => `${sequencial}-${ano}`;

/** Year of the number, counted in the office time zone: 12/31 at 10pm is still the old year. */
export const getAnoDaVisita = (agora: Date): number => Number(dataLocal(agora).slice(0, 4));

const readSequencial = (numero: string | null, ano: number): number => {
  const partes = NUMERO_DA_VISITA.exec((numero ?? "").trim());
  if (!partes || Number(partes[2]) !== ano) return 0;
  return Number(partes[1]);
};

/**
 * Highest N already used in the year. Visits imported from the service desk bring the number ready;
 * the first new visit of the year continues after them instead of repeating "1-AAAA".
 */
export const findMaiorSequencial = (numeros: readonly (string | null)[], ano: number): number =>
  numeros.reduce((maior, numero) => Math.max(maior, readSequencial(numero, ano)), 0);
