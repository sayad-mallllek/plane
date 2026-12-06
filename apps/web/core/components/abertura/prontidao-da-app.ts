/**
 * "The application has loaded" signal: whoever mounts the root announces, the opening listens.
 *
 * It is a signal and not React state because the opening lives OUTSIDE the application
 * tree (it is in the layout, before the router) and needs to know when the real root
 * mounted. Whoever subscribes after the announcement is notified right away.
 */

type Ouvinte = () => void;

export type ProntidaoDaApp = {
  isPronta: () => boolean;
  markPronta: () => void;
  /** Returns the function that cancels the subscription. */
  onPronta: (ouvinte: Ouvinte) => () => void;
};

export function buildProntidaoDaApp(): ProntidaoDaApp {
  let pronta = false;
  const ouvintes = new Set<Ouvinte>();

  return {
    isPronta: () => pronta,
    markPronta: () => {
      if (pronta) return;
      pronta = true;
      ouvintes.forEach((ouvinte) => ouvinte());
      ouvintes.clear();
    },
    onPronta: (ouvinte) => {
      if (pronta) {
        ouvinte();
        return () => {};
      }
      ouvintes.add(ouvinte);
      return () => ouvintes.delete(ouvinte);
    },
  };
}

/** The single instance of the application. */
export const prontidaoDaApp = buildProntidaoDaApp();
