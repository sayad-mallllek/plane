"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { useParams } from "next/navigation";
import type { EditorRefApi } from "@plane/editor";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { cn } from "@plane/utils";
// components
import { ComparacaoDeMelhoria } from "@/components/ia/comparacao-de-melhoria";
// hooks
import { useMelhoriaDeTexto } from "@/hooks/use-melhoria-de-texto";
// services
import type { TAlvoDaMelhoria, TContextoDaMelhoria } from "@/services/ai.service";
import { propostaIdentica, semProposta } from "@/services/ai.service";

/** The context the screen sends along; the server completes it from the database. */
export type AiContext = TContextoDaMelhoria;

type Props = {
  editorRef: React.RefObject<EditorRefApi>;
  workspaceSlug?: string;
  disabled?: boolean;
  className?: string;
  /** Optional context to send to the AI for better results */
  context?: AiContext;
  /** Where the button is: gives the server the database context and the permission. */
  alvo?: TAlvoDaMelhoria;
};

/** What the editor holds when nothing is written. */
const VAZIOS = new Set(["", "<p></p>"]);

/**
 * "Improve with AI": requests the proposal and **opens the comparison**; it writes nothing.
 *
 * The button used to replace the text by itself and announce "Text improved: the content was
 * updated by the AI". In production it did this with a proposal identical to the original:
 * it announced success without changing anything, which is worse than an error, because it lies.
 *
 * Now there are two paths and both belong to the author: "Keep mine" does not touch the
 * editor, "Use the AI one" is the only one that writes. When the AI produces no proposal,
 * the message says exactly that (Part 3 of the contract in
 * `.claude/CONTRATO_IA_REQUISITOS.md`).
 */
export function AiImproveButton({ editorRef, workspaceSlug: propSlug, disabled, className, context, alvo }: Props) {
  const [comparando, setComparando] = useState(false);
  const { workspaceSlug: paramSlug } = useParams();
  const slug = propSlug ?? paramSlug?.toString() ?? "";
  const { melhoria, melhorando, pedir, descartar } = useMelhoriaDeTexto({
    workspaceSlug: slug,
    contexto: context,
    alvo,
  });

  const handleImprove = async () => {
    const editor = editorRef.current;
    if (!editor || melhorando || disabled) return;
    const html = editor.getDocument().html ?? "";
    if (VAZIOS.has(html.trim())) {
      setToast({ type: TOAST_TYPE.INFO, title: "No text", message: "Write something before improving." });
      return;
    }
    descartar();
    try {
      const proposta = await pedir(html);
      // The server knows whether the AI stayed silent or returned the same text; when it
      // explains, its explanation is worth more than our fallback sentence.
      if (!proposta || semProposta(proposta)) {
        setToast({
          type: TOAST_TYPE.INFO,
          title: "No proposal",
          message: proposta?.motivo ?? "The AI could not improve this text. Your text stays as it is.",
        });
        return;
      }
      if (propostaIdentica(proposta)) {
        setToast({
          type: TOAST_TYPE.INFO,
          title: "Nothing changed",
          message: "The AI returned the same text you wrote.",
        });
        return;
      }
      setComparando(true);
    } catch (err: unknown) {
      const detalhe = (err as { detail?: string } | undefined)?.detail;
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "AI error",
        message:
          detalhe ?? "Could not connect to the AI provider. Configure it in Settings → AI providers.",
      });
    }
  };

  const manterOMeu = () => setComparando(false);

  const usarODaIa = (proposta: string) => {
    editorRef.current?.setEditorValue(proposta, true);
    setComparando(false);
    setToast({
      type: TOAST_TYPE.SUCCESS,
      title: "Proposal applied",
      message: "The AI text replaced yours in the editor.",
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={handleImprove}
        disabled={melhorando || disabled}
        title="Improve with AI (compares your text with the proposal before replacing)"
        className={cn(
          "inline-flex items-center gap-1.5 rounded px-2 py-1 text-12 font-medium transition-colors",
          "hover:border-accent-primary border border-subtle text-secondary hover:text-accent-primary",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
      >
        <Sparkles className={cn("h-3.5 w-3.5", melhorando && "animate-pulse")} />
        {melhorando ? "Improving..." : "Improve with AI"}
      </button>
      <ComparacaoDeMelhoria aberta={comparando} melhoria={melhoria} aoManter={manterOMeu} aoAplicar={usarODaIa} />
    </>
  );
}
