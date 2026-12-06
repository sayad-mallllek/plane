/**
 * The ticket number in the system ALWAYS comes with the system name
 * ("Recursos Humanos · RECUR1-7"). The prefix is generated on import from the
 * name (RECUR1, LICITA2) and alone does not say which system the ticket is in.
 */
type Sistema = { name?: string | null; identifier?: string | null };

const buildNumero = (sistema: Sistema, numero: number | string): string | null =>
  typeof numero === "string" ? numero : sistema.identifier ? `${sistema.identifier}-${numero}` : null;

export const formatNumeroNoSistema = (
  sistema: Sistema | null | undefined,
  numero: number | string | null | undefined
): string | null => {
  if (!sistema || numero === null || numero === undefined) return null;
  const noSistema = buildNumero(sistema, numero);
  if (!noSistema) return null;
  return sistema.name ? `${sistema.name} · ${noSistema}` : noSistema;
};
