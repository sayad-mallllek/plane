/**
 * Requirements AI form. Keeps the draft of what is being edited
 * and only sends it back to the server when someone clicks save.
 *
 * The options depend on each other: without analysis there is no mode, without mode
 * `exigir` there is no minimum score. Instead of hiding the ones that do not apply, each one
 * is dimmed with the reason written out (see `LinhaDeOpcao`).
 */
import { useEffect, useState } from "react";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Input, ToggleSwitch } from "@plane/ui";
// components
import { LinhaDeOpcao } from "@/components/workspace/settings/ia-requisitos/linha-de-opcao";
import { SeletorDeModo } from "@/components/workspace/settings/ia-requisitos/seletor-de-modo";
// services
import {
  MINIMO_ACEITACAO_MAXIMO,
  MINIMO_ACEITACAO_MINIMO,
  type TConfiguracaoDeIa,
} from "@/services/configuracao-de-ia.service";

/** Reasons shown when the option exists but does not apply now. */
const MOTIVO = {
  semAnalise: "Available when analysis on save is turned on.",
  semModoExigir: "Only applies in Require mode. In the other modes the score shows as information and blocks nothing.",
  modoSilencioso: "In Silent mode nothing is shown to whoever saves.",
} as const;

/** Why the minimum score does not apply now; `undefined` when it does. */
function motivoDaNotaMinima(valores: TConfiguracaoDeIa): string | undefined {
  if (!valores.analise_ativa) return MOTIVO.semAnalise;
  if (valores.modo !== "exigir") return MOTIVO.semModoExigir;
  return undefined;
}

/** Why the meter does not apply now; `undefined` when it does. */
function motivoDoIndicador(valores: TConfiguracaoDeIa): string | undefined {
  if (!valores.analise_ativa) return MOTIVO.semAnalise;
  if (valores.modo === "silencioso") return MOTIVO.modoSilencioso;
  return undefined;
}

type Props = {
  configuracao: TConfiguracaoDeIa;
  onSalvar: (valores: TConfiguracaoDeIa) => Promise<unknown>;
};

export function FormularioIaRequisitos({ configuracao, onSalvar }: Props) {
  const [rascunho, setRascunho] = useState<TConfiguracaoDeIa>(configuracao);
  // The score field holds text so it can be cleared and retyped; the
  // number is only enforced on save.
  const [minimoTexto, setMinimoTexto] = useState(String(configuracao.minimo_aceitacao));
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setRascunho(configuracao);
    setMinimoTexto(String(configuracao.minimo_aceitacao));
  }, [configuracao]);

  const alterar = <T extends keyof TConfiguracaoDeIa>(chave: T, valor: TConfiguracaoDeIa[T]) =>
    setRascunho((atual) => ({ ...atual, [chave]: valor }));

  const analiseDesligada = !rascunho.analise_ativa;
  const minimoNumero = Number(minimoTexto);
  const minimoValido =
    minimoTexto.trim() !== "" &&
    Number.isInteger(minimoNumero) &&
    minimoNumero >= MINIMO_ACEITACAO_MINIMO &&
    minimoNumero <= MINIMO_ACEITACAO_MAXIMO;

  const motivoDaNota = motivoDaNotaMinima(rascunho);
  const notaMinimaHabilitada = !motivoDaNota;
  const motivoDoMedidor = motivoDoIndicador(rascunho);

  const handleSalvar = async () => {
    if (notaMinimaHabilitada && !minimoValido) {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error",
        message: `The minimum score must be a whole number between ${MINIMO_ACEITACAO_MINIMO} e ${MINIMO_ACEITACAO_MAXIMO}.`,
      });
      return;
    }

    setSalvando(true);
    try {
      await onSalvar({
        ...rascunho,
        minimo_aceitacao: minimoValido ? minimoNumero : configuracao.minimo_aceitacao,
      });
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: "Saved",
        message: "Requirements AI settings updated.",
      });
    } catch (err: unknown) {
      const erro = err as { detail?: string };
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error",
        message: erro?.detail || "Could not save the settings.",
      });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="flex max-w-2xl flex-col gap-5 py-2">
      <LinhaDeOpcao
        titulo="Suggest text while writing"
        explicacao="While someone types the ticket, the AI shows the suggested continuation in gray. Tab accepts, Esc dismisses, typing on ignores it."
      >
        <ToggleSwitch
          value={rascunho.fantasma_ativo}
          onChange={(v: boolean) => alterar("fantasma_ativo", v)}
          label="Suggest text while writing"
        />
      </LinhaDeOpcao>

      <LinhaDeOpcao
        titulo="Analyze the ticket on save"
        explicacao="On save, the AI checks the ticket against the requirements-gathering checklist and says what is still missing. When off, nothing is analyzed and the options below no longer apply."
      >
        <ToggleSwitch
          value={rascunho.analise_ativa}
          onChange={(v: boolean) => alterar("analise_ativa", v)}
          label="Analyze the ticket on save"
        />
      </LinhaDeOpcao>

      <LinhaDeOpcao
        titulo="Also analyze comments"
        explicacao="Applies the same check to the ticket comments, not just the opening text."
        motivoDesabilitado={analiseDesligada ? MOTIVO.semAnalise : undefined}
      >
        <ToggleSwitch
          value={rascunho.analise_em_comentarios}
          onChange={(v: boolean) => alterar("analise_em_comentarios", v)}
          disabled={analiseDesligada}
          label="Also analyze comments"
        />
      </LinhaDeOpcao>

      <LinhaDeOpcao
        titulo="What to do with the analysis result"
        explicacao="Sets whether the result is just a warning, blocks saving, or is kept without being shown."
        motivoDesabilitado={analiseDesligada ? MOTIVO.semAnalise : undefined}
        controleAbaixo
      >
        <SeletorDeModo
          valor={rascunho.modo}
          onChange={(modo) => alterar("modo", modo)}
          minimoAceitacao={minimoValido ? minimoNumero : configuracao.minimo_aceitacao}
          disabled={analiseDesligada}
        />
      </LinhaDeOpcao>

      <LinhaDeOpcao
        titulo="Minimum score to save"
        explicacao="From 0 to 100. In Require mode, the ticket can only be saved at or above this acceptance score."
        motivoDesabilitado={motivoDaNota}
        controleAbaixo
      >
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={MINIMO_ACEITACAO_MINIMO}
            max={MINIMO_ACEITACAO_MAXIMO}
            step={1}
            value={minimoTexto}
            onChange={(e) => setMinimoTexto(e.target.value)}
            disabled={!notaMinimaHabilitada}
            hasError={notaMinimaHabilitada && !minimoValido}
            className="w-24"
          />
          <span className="text-13 text-secondary">%</span>
        </div>
      </LinhaDeOpcao>

      <LinhaDeOpcao
        titulo="Show the acceptance meter"
        explicacao="Shows the percentage reached and the list of what is missing in the ticket window, so readers know what to fix."
        motivoDesabilitado={motivoDoMedidor}
      >
        <ToggleSwitch
          value={rascunho.mostrar_indicador}
          onChange={(v: boolean) => alterar("mostrar_indicador", v)}
          disabled={Boolean(motivoDoMedidor)}
          label="Show the acceptance meter"
        />
      </LinhaDeOpcao>

      <div>
        <Button variant="primary" size="sm" onClick={handleSalvar} loading={salvando}>
          {salvando ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}
