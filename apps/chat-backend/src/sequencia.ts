/**
 * Processes a list ONE item at a time, isolating each failure.
 *
 * Timers close several conversations in the same pass, and each closing
 * sends a message via Z-API. In parallel, dozens of simultaneous sends hit the
 * provider limit (the SAC slept 5 s between each); and one conversation with a
 * problem must not stop the others from closing.
 */
export function runInSequence<T>(
  itens: readonly T[],
  fazer: (item: T) => Promise<unknown>,
  rotulo: string
): Promise<void> {
  return itens.reduce<Promise<void>>(
    (anterior, item) =>
      anterior.then(() =>
        fazer(item).then(
          () => undefined,
          (e) => console.error(`[${rotulo}]`, e)
        )
      ),
    Promise.resolve()
  );
}
