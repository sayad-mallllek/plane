/**
 * The `tipo` that the AI contract asks for ("correcao" | "melhoria") comes from the ticket's
 * LABELS, not from `type_id` — the company taxonomy lives in
 * `labels`, with three names repeated in every project.
 *
 * It is this field that makes the model choose what to demand: steps and
 * reproducibility on a fix, pain and scope on an improvement. Without a recognized
 * label we end up with no `tipo`, and the model decides on its own.
 */
import { useLabel } from "@/hooks/store/use-label";

/** "Projeto" is an evolution: the class only has the fix and improvement templates. */
const TIPO_POR_ETIQUETA: Record<string, string> = {
  correcao: "correcao",
  melhoria: "melhoria",
  projeto: "melhoria",
};

/** Fix beats improvement when both labels are on the ticket. */
const PRECEDENCIA = ["correcao", "melhoria"];

/** Accepts "Correção", "correcao" and "CORREÇÃO" as the same name. */
const normalizarNome = (nome: string): string =>
  nome
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export const useTipoDeRequisito = (labelIds: string[] | null | undefined): string | undefined => {
  const { getLabelById } = useLabel();

  if (!labelIds?.length) return undefined;

  // a deleted label or one from another project simply matches nothing
  const encontrados = new Set(
    labelIds.map((id) => TIPO_POR_ETIQUETA[normalizarNome(getLabelById(id)?.name ?? "")]).filter(Boolean)
  );

  return PRECEDENCIA.find((tipo) => encontrados.has(tipo));
};
