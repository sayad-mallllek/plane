/**
 * Saves fictitious ombudsman entries for the team to test the flow in staging.
 * Idempotent: the `TESTE-OUV-NN` protocol marks what was already saved, so
 * running again only restores what is missing (including what someone deleted).
 *
 * Usage:
 *   DATABASE_URL=postgresql://... bun run scripts/seed-ouvidorias.ts
 *   (no servidor: docker exec plane-api-ts bun run scripts/seed-ouvidorias.ts)
 */
import prisma from "@db";
import { PROTOCOLO_DE_TESTE, buildOuvidoriasDeTeste } from "@scripts/ouvidorias-de-teste";

const WORKSPACE_SLUG = process.env.WORKSPACE_SLUG ?? "quality";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@plane.so";
/** How many entities rotate among the records. */
const ENTIDADES = 5;

const findEntidadesComCnpj = (workspaceId: string) =>
  prisma.entity.findMany({
    where: { workspaceId, deletedAt: null, isActive: true, cnpj: { not: null }, NOT: { cnpj: "" } },
    select: { id: true, cnpj: true },
    orderBy: { name: "asc" },
    take: ENTIDADES,
  });

const findProtocolosGravados = async (workspaceId: string) =>
  new Set(
    (
      await prisma.ouvidoria.findMany({
        where: { workspaceId, protocol: { startsWith: PROTOCOLO_DE_TESTE } },
        select: { protocol: true },
      })
    ).map((o) => o.protocol)
  );

async function main() {
  const ws = await prisma.workspace.findFirstOrThrow({ where: { slug: WORKSPACE_SLUG } });
  const [entidades, leitor, gravados] = await Promise.all([
    findEntidadesComCnpj(ws.id),
    prisma.user.findFirst({ where: { email: ADMIN_EMAIL }, select: { id: true } }),
    findProtocolosGravados(ws.id),
  ]);

  if (!entidades.length) {
    console.log("[ouvidorias] no active entity with a CNPJ; nothing to create.");
    return;
  }

  const linhas = buildOuvidoriasDeTeste({
    workspaceId: ws.id,
    entidades,
    leitorId: leitor?.id ?? null,
    agora: new Date(),
  }).filter((linha) => !gravados.has(linha.protocol ?? null));

  const { count } = await prisma.ouvidoria.createMany({ data: linhas });
  console.log(`[ouvidorias] ${count} created, ${gravados.size} already existed, across ${entidades.length} entity(ies).`);
}

main()
  .catch((erro) => {
    console.error(erro);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
