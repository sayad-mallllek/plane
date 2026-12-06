/**
 * Routes that leave no trace of who called. Today only the anonymous report registration:
 * in an anonymous one, any precise instant stored next to the user (the "last
 * use" of the API key, for example) would make it possible to find out the author.
 */
const ROTAS_SEM_RASTRO: Array<{ method: string; path: RegExp }> = [
  { method: "POST", path: /^\/api\/v1\/workspaces\/[^/]+\/denuncias\/?$/ },
];

export const isRotaSemRastro = (method: string, pathname: string): boolean =>
  ROTAS_SEM_RASTRO.some((r) => r.method === method.toUpperCase() && r.path.test(pathname));
