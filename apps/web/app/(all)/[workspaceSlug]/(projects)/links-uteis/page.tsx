/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Useful links: the addresses the team hands to clients, candidates and the TV,
// gathered in one place. Addresses are built from this screen's ORIGIN,
// so the copied link also opens from outside.

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Link2 } from "lucide-react";
import { PageHead } from "@/components/core/page-title";
import { CartaoDeLink } from "@/components/links-uteis/cartao-de-link";
import { AvisoDaPagina, CabecalhoDaPagina } from "@/components/ouvidoria/comum";
// hooks
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useLinksUteis } from "@/hooks/use-links-uteis";

const readOrigem = () => (typeof window === "undefined" ? "" : window.location.origin);

function LinksUteisPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { currentWorkspace } = useWorkspace();
  const { grupos, error, isLoading } = useLinksUteis(slug);
  const origem = readOrigem();

  const pageTitle = currentWorkspace?.name ? `${currentWorkspace.name} - Useful links` : "Useful links";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <PageHead title={pageTitle} />
      <CabecalhoDaPagina
        icone={<Link2 className="h-5 w-5 text-secondary" />}
        titulo="Useful links"
        subtitulo="Ready-made addresses to hand to the client, the candidate and the room TV."
      />

      <div className="flex-1 space-y-6 overflow-y-auto p-6">
        {error && <AvisoDaPagina>Could not load the links. Try again shortly.</AvisoDaPagina>}
        {isLoading && <div className="h-40 animate-pulse rounded-lg border border-subtle bg-surface-2" />}

        {grupos.map((grupo) => (
          <section key={grupo.chave} className="space-y-3">
            <h2 className="text-13 font-semibold text-secondary uppercase">{grupo.titulo}</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {grupo.cartoes.map((cartao) => (
                <CartaoDeLink key={cartao.chave} cartao={cartao} origem={origem} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export default observer(LinksUteisPage);
