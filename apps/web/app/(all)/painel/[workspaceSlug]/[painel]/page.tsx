"use client";

/**
 * Full-screen TV panel: `/:workspaceSlug/painel/:painel`.
 *
 * It lives OUTSIDE the workspace layout on purpose: the TV opens this URL without a Plane
 * login, with the panel key in `?key=`. Anyone already logged in to the workspace opens it
 * with no key at all, whatever the role.
 */
import { useParams } from "next/navigation";
import { PageHead } from "@/components/core/page-title";
import { ErroDoPainel } from "@/components/painel-tv/moldura";
import { PainelDaTvPage } from "@/components/painel-tv/painel-da-tv";
import { isPainelDaTv, readTituloDoPainel } from "@/components/painel-tv/painel-helpers";

function PainelDeTvPage() {
  const { workspaceSlug, painel } = useParams() as { workspaceSlug: string; painel: string };
  const busca = typeof window === "undefined" ? "" : window.location.search;

  if (!isPainelDaTv(painel)) {
    return (
      <ErroDoPainel mensagem="Unknown panel" detalhe="Check the panel address on the Reports screen." />
    );
  }

  return (
    <>
      <PageHead title={readTituloDoPainel(painel)} />
      <PainelDaTvPage workspaceSlug={workspaceSlug} painel={painel} busca={busca} />
    </>
  );
}

export default PainelDeTvPage;
