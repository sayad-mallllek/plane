/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// local imports
import { readErroDoCampo } from "@/components/chat/atendente/atendente-helpers";
import { useAtendenteApi, useFrasesDoEspaco, useFrasesProntas } from "@/components/chat/atendente/use-atendente";
import type { ErroDoChat, EscopoDaFrase, FrasePronta } from "@/services/atendente.service";

const CAIXA = "w-full rounded-md border bg-surface-1 px-2 py-1.5 text-sm text-primary outline-none";
const BOTAO = "rounded-md bg-accent-primary px-3 py-1.5 text-13 text-on-color disabled:opacity-50";
const BOTAO_LEVE = "rounded-md border border-subtle px-3 py-1.5 text-13";

const mensagemDoErro = (e: unknown) => (e as ErroDoChat | null)?.detail ?? "Try again.";

type EditorProps = {
  slug: string;
  apiUrl: string;
  /** Group being edited: the workspace ones (settings) or the personal ones (composer). */
  escopo: EscopoDaFrase;
  frases: FrasePronta[];
  isLoading: boolean;
  /** Reloads the list after saving. */
  onMudou: () => Promise<unknown>;
  descricao: string;
  /** What shows when the group is empty. */
  vazio: ReactNode;
};

/**
 * Adds, changes and deletes the phrases of a group. The same screen serves the workspace
 * phrases (Phrases tab of the settings) and those of each agent (composer): only
 * the `escopo` changes, which picks the route.
 */
export function EditorDeFrases({ slug, apiUrl, escopo, frases, isLoading, onMudou, descricao, vazio }: EditorProps) {
  const api = useAtendenteApi(apiUrl);
  const [nova, setNova] = useState("");
  const [erro, setErro] = useState<ErroDoChat | null>(null);

  const run = async (acao: () => Promise<unknown>, sucesso: string) => {
    try {
      await acao();
      setErro(null);
      await onMudou();
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Salvo", message: sucesso });
    } catch (e) {
      setErro(e as ErroDoChat);
      setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: mensagemDoErro(e) });
    }
  };

  const create = () =>
    run(async () => {
      await api.createFrase(slug, escopo, { texto: nova, ordem: frases.length });
      setNova("");
    }, "Phrase added.");

  if (isLoading) return <div className="text-sm text-secondary">Loading…</div>;

  const erroDoTexto = readErroDoCampo(erro, "texto");

  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <p className="text-12 text-secondary">{descricao}</p>
      {frases.length === 0 && vazio}
      {frases.map((frase, i) => (
        <LinhaDaFrase
          key={frase.id}
          frase={frase}
          onSalvar={(texto) =>
            void run(() => api.updateFrase(slug, escopo, frase.id, { texto, ordem: i }), "Frase alterada.")
          }
          onExcluir={() => void run(() => api.deleteFrase(slug, escopo, frase.id), "Phrase deleted.")}
        />
      ))}
      <div className="flex flex-col gap-1">
        <span className="text-13 font-medium">New phrase</span>
        <textarea
          rows={2}
          value={nova}
          onChange={(e) => setNova(e.target.value)}
          className={`${CAIXA} ${erroDoTexto ? "border-danger-strong" : "border-subtle"}`}
        />
        {erroDoTexto && <span className="text-11 text-danger-primary">{erroDoTexto}</span>}
        <button type="button" className={`${BOTAO} self-start`} onClick={() => void create()}>
          Incluir
        </button>
      </div>
    </div>
  );
}

/**
 * "Phrases" tab of the chat settings (`chat.frases_do_espaco`): the workspace
 * phrases, which every agent sees in the composer.
 */
export function AbaDeFrases({ slug, apiUrl }: { slug: string; apiUrl: string }) {
  const { frases, isLoading, api, refetch: refetchDoEspaco } = useFrasesDoEspaco(apiUrl, slug);
  // The composer reads another list (workspace and personal): reload together.
  const { refetch: refetchDoCompositor } = useFrasesProntas(apiUrl, slug);
  const refetch = () => Promise.all([refetchDoEspaco(), refetchDoCompositor()]);

  const seedPadrao = async () => {
    try {
      await api.seedFrasesPadrao(slug);
      await refetch();
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Saved", message: "Default phrases added." });
    } catch (e) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Not saved", message: mensagemDoErro(e) });
    }
  };

  return (
    <EditorDeFrases
      slug={slug}
      apiUrl={apiUrl}
      escopo="espaco"
      frases={frases}
      isLoading={isLoading}
      onMudou={refetch}
      descricao="Workspace phrases: every agent sees them in the phrases button, next to the message."
      vazio={
        <div className="flex items-center gap-3 rounded-md border border-dashed border-subtle p-3 text-13 text-secondary">
          No phrases registered.
          <button type="button" className={BOTAO_LEVE} onClick={() => void seedPadrao()}>
            Use the default phrases
          </button>
        </div>
      }
    />
  );
}

function LinhaDaFrase({
  frase,
  onSalvar,
  onExcluir,
}: {
  frase: FrasePronta;
  onSalvar: (texto: string) => void;
  onExcluir: () => void;
}) {
  const [texto, setTexto] = useState(frase.texto);
  const alterada = texto !== frase.texto;
  return (
    <div className="flex items-start gap-2">
      <textarea
        rows={2}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        className={`${CAIXA} border-subtle`}
      />
      <div className="flex flex-col gap-1">
        <button type="button" className={BOTAO} disabled={!alterada} onClick={() => onSalvar(texto)}>
          Save
        </button>
        <button
          type="button"
          className="rounded p-1.5 text-secondary hover:bg-danger-subtle hover:text-danger-primary"
          onClick={onExcluir}
          title="Delete phrase"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
