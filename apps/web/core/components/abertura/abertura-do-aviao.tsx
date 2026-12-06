/**
 * Avião opening: the screen that covers everything on every full load.
 *
 * It lives in the root layout, OUTSIDE the router, for two reasons: it appears already in the
 * pre-rendered HTML (before the bundle arrives) and is not remounted by navigation
 * inside the application. It appears on every reload, and only leaves when the application
 * reported that it mounted (`prontidaoDaApp`): the scene animates while the bundle loads
 * and disappears as soon as the application is ready, without waiting for the plane to land (waiting
 * for the whole cycle tired out people who reload many times a day).
 *
 * The first client render must match the pre-rendered HTML,
 * so the initial state is always "open": nothing here depends on theme,
 * window or preference before mounting.
 */
import AviaoMark from "@/app/assets/logos/aviao-mark.svg?url";
import { useEffect, useRef, useState, type AnimationEvent } from "react";
import { Cena } from "./cena";
import { buildControleDaAbertura, type ControleDaAbertura } from "./controle-da-abertura";
import { prontidaoDaApp } from "./prontidao-da-app";

/** Same value as `--ab-ciclo` in `styles/abertura.css`. */
const CICLO_MS = 6500;
/** Safety net: if the animation events do not come, it leaves after a cycle and a half. */
const TEMPO_ESGOTADO_MS = CICLO_MS * 1.5;

const ANIMACAO_DO_VOO = "abertura-voo";
const ANIMACAO_DE_SAIDA = "abertura-sair";

type Fase = "aberta" | "saindo" | "encerrada";

export function AberturaDoAviao() {
  const [fase, setFase] = useState<Fase>("aberta");
  const controle = useRef<ControleDaAbertura | null>(null);

  useEffect(() => {
    const atual = buildControleDaAbertura({
      exigirCicloCompleto: false,
      onEncerrar: () => setFase("saindo"),
    });
    controle.current = atual;

    let temporizador: ReturnType<typeof setTimeout> | null = null;
    const cancelarAssinatura = prontidaoDaApp.onPronta(() => {
      atual.markPronta();
      temporizador = setTimeout(atual.onTempoEsgotado, TEMPO_ESGOTADO_MS);
    });

    return () => {
      cancelarAssinatura();
      if (temporizador) clearTimeout(temporizador);
    };
  }, []);

  if (fase === "encerrada") return null;

  const onIteracao = (evento: AnimationEvent<HTMLDivElement>) => {
    if (evento.animationName === ANIMACAO_DO_VOO) controle.current?.onFimDoCiclo();
  };

  const onFimDaSaida = (evento: AnimationEvent<HTMLDivElement>) => {
    if (evento.animationName === ANIMACAO_DE_SAIDA) setFase("encerrada");
  };

  return (
    <div
      className={fase === "saindo" ? "abertura abertura--saindo" : "abertura"}
      role="status"
      aria-label="Loading Avião"
      onAnimationEnd={onFimDaSaida}
    >
      <div onAnimationIteration={onIteracao}>
        <Cena />
      </div>
      <div className="abertura__marca">
        <img src={AviaoMark} alt="" />
        <div>
          <div className="abertura__nome">Avião</div>
          <div className="abertura__lema">Service and tickets</div>
        </div>
      </div>
      <p className="abertura__legenda">Preparing for takeoff…</p>
    </div>
  );
}
