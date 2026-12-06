/**
 * When the opening screen can leave.
 *
 * Two conditions, in this order: the application signaled it is ready AND the plane
 * finished a cycle (landed). If the application is slow, the cycle repeats until it
 * arrives; if it arrives mid-flight, it waits for landing. That way nobody sees the
 * plane vanish in mid-air, and every load shows the whole scene at least once.
 *
 * `exigirCicloCompleto: false` is for those who asked for reduced motion: without
 * animation there is no cycle, so the screen leaves as soon as the application is ready.
 * `onTempoEsgotado` is the safety net for browsers that do not fire the
 * animation events; it never ends before the application is ready.
 */

export type OpcoesDoControle = {
  exigirCicloCompleto: boolean;
  onEncerrar: () => void;
};

export type ControleDaAbertura = {
  markPronta: () => void;
  onFimDoCiclo: () => void;
  onTempoEsgotado: () => void;
  isEncerrada: () => boolean;
};

export function buildControleDaAbertura({ exigirCicloCompleto, onEncerrar }: OpcoesDoControle): ControleDaAbertura {
  let pronta = false;
  let encerrada = false;

  const encerrar = () => {
    if (encerrada || !pronta) return;
    encerrada = true;
    onEncerrar();
  };

  return {
    markPronta: () => {
      pronta = true;
      if (!exigirCicloCompleto) encerrar();
    },
    onFimDoCiclo: encerrar,
    onTempoEsgotado: encerrar,
    isEncerrada: () => encerrada,
  };
}
