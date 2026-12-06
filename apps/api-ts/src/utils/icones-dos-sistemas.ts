// Icon of each system (project) coming from the SAC TV panel.
//
// The legacy panel drew the icons from a single sprite
// (`intranet/painel/img/imgFundoIcones.png`), indexed by `sistemas_id`. The
// crop is in `scripts/data/icones-sistemas.json` (sistemas_id → data URI)
// and the migrated project's `external_id` is that same `sistemas_id`.
//
// The icon goes as a data URI in the project's own logo: it depends on neither storage
// nor login, so it also shows on the TV panels, which open without a session.

export type IconeDoSistema = { in_use: "image"; image: { url: string } };

type ProjetoComLogo = {
  id: string;
  externalSource: string | null;
  externalId: string | null;
  iconProp: unknown;
};

export type AtualizacaoDeIcone = { projectId: string; iconProp: IconeDoSistema };

const ORIGEM_SAC = "sac_migration";

export const buildIconeDoSistema = (url: string): IconeDoSistema => ({ in_use: "image", image: { url } });

const readLogo = (iconProp: unknown) => (iconProp ?? {}) as { in_use?: string; image?: { url?: string } };

// An emoji or icon chosen in Plane is someone's decision: the import does not touch it.
const isLogoEscolhidoNoPlane = (iconProp: unknown) => {
  const inUse = readLogo(iconProp).in_use;
  return inUse === "emoji" || inUse === "icon";
};

const isMesmaImagem = (iconProp: unknown, url: string) => readLogo(iconProp).image?.url === url;

export function planIconesDosSistemas(
  projetos: ProjetoComLogo[],
  icones: Record<string, string>
): AtualizacaoDeIcone[] {
  return projetos.flatMap((projeto) => {
    if (projeto.externalSource !== ORIGEM_SAC || !projeto.externalId) return [];
    const url = icones[projeto.externalId];
    if (!url) return [];
    if (isLogoEscolhidoNoPlane(projeto.iconProp) || isMesmaImagem(projeto.iconProp, url)) return [];
    return [{ projectId: projeto.id, iconProp: buildIconeDoSistema(url) }];
  });
}
