/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Megaphone, Plus } from "lucide-react";
import { cn } from "@plane/utils";
// components
import { CLASSE_DO_CARTAO, CartaoDoPainel } from "@/components/home/painel/cartao";
// hooks
import { useMuralActions, useMuralHome } from "@/hooks/use-mural";
// local imports
import { countRecadosNovos } from "./helpers";
import { MuralModais, useMuralModais } from "./modais";
import { MuralRecadoCard } from "./recado-card";

type Props = { workspaceSlug: string };

/** How many messages fit in the home card; the rest stay on the message board. */
const RECADOS_NA_HOME = 3;

const LINK =
  "flex items-center gap-1 rounded text-12 text-accent-primary hover:underline focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:outline-none";

type TAcoesProps = { workspaceSlug: string; canPublish: boolean; onNew: () => void };

function AcoesDoMural({ workspaceSlug, canPublish, onNew }: TAcoesProps) {
  return (
    <div className="flex shrink-0 items-center gap-3">
      {canPublish && (
        <button type="button" onClick={onNew} className={LINK}>
          <Plus aria-hidden className="size-3" /> New message
        </button>
      )}
      <Link href={`/${workspaceSlug}/mural/`} className={LINK}>
        View message board <ArrowRight aria-hidden className="size-3" />
      </Link>
    </div>
  );
}

/** No new message (or still loading): a single line, with the path to the message board. */
function MuralCompacto({ isCarregando, acoes }: { isCarregando: boolean; acoes: ReactNode }) {
  return (
    <section aria-label="Message board" className={cn(CLASSE_DO_CARTAO, "flex items-center gap-3 px-5 py-3")}>
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-accent-primary">
        <Megaphone aria-hidden className="size-3.5" />
      </span>
      <p className={cn("min-w-0 flex-1 truncate text-13 text-secondary", isCarregando && "animate-pulse")}>
        <span className="font-medium text-primary">Message board</span>
        {!isCarregando && <span> · No new messages</span>}
      </p>
      {acoes}
    </section>
  );
}

/**
 * Message board on the home, at the top: with a new message, the first three in the queue (unread
 * and pinned first); without a new message, a line with the link to the message board.
 */
export function MuralHomeSection({ workspaceSlug }: Props) {
  const { data: recados, isLoading } = useMuralHome(workspaceSlug);
  const { canPublish } = useMuralActions(workspaceSlug);
  const modais = useMuralModais();
  const novos = countRecadosNovos(recados);
  const acoes = <AcoesDoMural workspaceSlug={workspaceSlug} canPublish={canPublish} onNew={modais.onNew} />;

  return (
    <>
      {isLoading || novos === 0 ? (
        <MuralCompacto isCarregando={isLoading} acoes={acoes} />
      ) : (
        <CartaoDoPainel
          titulo="Message board"
          subtitulo={`${novos} ${novos === 1 ? "new message" : "new messages"}`}
          acao={acoes}
        >
          <div className="flex flex-col gap-2">
            {recados?.slice(0, RECADOS_NA_HOME).map((recado) => (
              <MuralRecadoCard key={recado.id} recado={recado} onOpen={modais.onOpen} />
            ))}
          </div>
        </CartaoDoPainel>
      )}
      <MuralModais workspaceSlug={workspaceSlug} modais={modais} />
    </>
  );
}
