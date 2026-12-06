/**
 * Screen rules of the ticket's "Change system".
 *
 * Who can change the system comes from the action matrix (`issue.change_system`),
 * queried in the component with `canInProject`: the screen does not decide by level.
 * The server does the rest (cancels the old one, opens the new one and links the two).
 */
import { sortBy } from "lodash-es";
import type { TChamadoMovido } from "@plane/types";

type Sentido = "para" | "de";

const PREFIXO_DA_DICA: Record<Sentido, string> = {
  para: "Moved to",
  de: "Came from",
};

const buildIdentificador = (chamado: TChamadoMovido) => `${chamado.project_identifier}-${chamado.sequence_id}`;

export const buildLinkDoChamadoMovido = (workspaceSlug: string, chamado: TChamadoMovido) =>
  `/${workspaceSlug}/browse/${buildIdentificador(chamado)}/`;

export const buildDicaDoChamadoMovido = (sentido: Sentido, chamado: TChamadoMovido) =>
  `${PREFIXO_DA_DICA[sentido]} ${buildIdentificador(chamado)}`;

type Sistema = { id: string; name: string };

export const listSistemasDeDestino = <T extends Sistema>(sistemas: (T | undefined)[], atualId: string): T[] =>
  sortBy(
    sistemas.filter((s): s is T => !!s && s.id !== atualId),
    (s) => s.name.toLocaleLowerCase("pt-BR")
  );
