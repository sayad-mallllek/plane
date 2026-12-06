/**
 * What each line of the ticket activity shows beyond the action text
 * (customer request, Oct 23, 2026): who did it, by name; the absolute date and time,
 * in the browser's time zone; and, on a stage change (the flow's department),
 * from which stage to which.
 */

const withZero = (valor: number) => String(valor).padStart(2, "0");

/** `dd/mm/yyyy hh:mm` in the browser's time zone; empty when there is no valid date. */
export const formatDataHoraDaAtividade = (iso: string | undefined | null): string => {
  const data = iso ? new Date(iso) : null;
  if (!data || Number.isNaN(data.getTime())) return "";
  const dia = `${withZero(data.getDate())}/${withZero(data.getMonth() + 1)}/${data.getFullYear()}`;
  return `${dia} ${withZero(data.getHours())}:${withZero(data.getMinutes())}`;
};

type TMudanca = { old_value?: string | null; new_value?: string | null };

/** "Triagem → Em Análise"; without the origin stage recorded, only the destination. */
export const buildMudancaDeEtapa = ({ old_value, new_value }: TMudanca): string =>
  [old_value, new_value].filter((etapa): etapa is string => !!etapa).join(" → ");

type TAutor = { first_name?: string | null; last_name?: string | null; display_name?: string | null };

/** Full name of who did it; without a registered name, the display name. */
export const readNomeDoAutor = (autor: TAutor | undefined | null): string => {
  const completo = [autor?.first_name, autor?.last_name].filter(Boolean).join(" ").trim();
  return completo || autor?.display_name || "";
};
