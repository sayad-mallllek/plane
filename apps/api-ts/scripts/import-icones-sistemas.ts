/**
 * Puts on the systems (projects) migrated from the service desk the icon that the legacy
 * TV panel used. Rule in `utils/icones-dos-sistemas.ts`.
 *
 * `scripts/data/icones-sistemas.json` (sistemas_id → 50x50 PNG as a data URI) was
 * cut from the sprite `intranet/painel/img/imgFundoIcones.png` with the positions
 * of `intranet/painel/painel_ti_posico.php`. Systems the legacy marked as
 * "put the icon" or "no system" have no icon and stay as they are.
 *
 * Idempotent, and does not replace an emoji or icon chosen in Plane.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... bun run scripts/import-icones-sistemas.ts
 *   DRY_RUN=true ...                    only reports
 */
import prisma from "@db";
import { planIconesDosSistemas } from "@utils/icones-dos-sistemas";
import icones from "./data/icones-sistemas.json";

const DRY_RUN = process.env.DRY_RUN === "true";

const projetos = await prisma.project.findMany({
  where: { deletedAt: null, externalSource: "sac_migration" },
  select: { id: true, externalSource: true, externalId: true, iconProp: true },
});

const atualizacoes = planIconesDosSistemas(projetos, icones as Record<string, string>);

for (const { projectId, iconProp } of atualizacoes) {
  if (DRY_RUN) continue;
  // oxlint-disable-next-line no-await-in-loop
  await prisma.project.update({ where: { id: projectId }, data: { iconProp } });
}

console.log(
  `[import-icones-sistemas] ${projetos.length} migrated system(s), ${atualizacoes.length} ${DRY_RUN ? "would receive" : "received"} the icon.`
);
await prisma.$disconnect();
