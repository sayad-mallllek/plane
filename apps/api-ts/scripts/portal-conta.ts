/**
 * Client portal accounts — create, change password, release systems and list.
 *
 * The portal (`/portal?workspace=<slug>`) has its own account: the client is not a
 * Plane user and does not take a seat. This script is the bootstrap and
 * rescue path (forgotten password) straight on the server; through the API there are the routes
 * `/api/v1/workspaces/:slug/portal-accounts/`, restricted to the administrator.
 *
 * Usage:
 *   # create (or update) an account and release two systems
 *   WORKSPACE=quality EMAIL=contato@prefeitura.gov.br SENHA=umaSenhaBoa \
 *     NOME="Example City Hall" SISTEMAS=SIART,CONTAB \
 *     DATABASE_URL=postgresql://... bun run scripts/portal-conta.ts
 *
 *   # only list what exists
 *   WORKSPACE=quality LISTAR=true DATABASE_URL=postgresql://... bun run scripts/portal-conta.ts
 *
 * `SISTEMAS` accepts the identifier (SIART) or the project id. Providing
 * `SISTEMAS` replaces the whole list; omitting it keeps the one already there.
 */

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const WORKSPACE = process.env.WORKSPACE?.trim();
const EMAIL = process.env.EMAIL?.toLowerCase().trim();
const SENHA = process.env.SENHA;
const NOME = process.env.NOME?.trim();
const SISTEMAS = process.env.SISTEMAS?.trim();
const LISTAR = process.env.LISTAR === "true";

function log(msg: string) {
  console.log(`[portal-conta] ${msg}`);
}

function encerrar(msg: string): never {
  log(msg);
  process.exit(1);
}

/** Projects requested by identifier OR id; what does not exist is reported, not ignored. */
async function resolverSistemas(workspaceId: string, lista: string): Promise<string[]> {
  const pedidos = lista
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!pedidos.length) return [];
  const projetos = await prisma.project.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      OR: [
        { identifier: { in: pedidos, mode: "insensitive" } },
        { id: { in: pedidos.filter((p) => p.includes("-")) } },
      ],
    },
    select: { id: true, identifier: true, name: true },
  });
  const achados = new Set(projetos.flatMap((p) => [p.identifier.toUpperCase(), p.id]));
  for (const pedido of pedidos) {
    if (!achados.has(pedido.toUpperCase()) && !achados.has(pedido))
      log(`warning: system "${pedido}" does not exist in this workspace.`);
  }
  projetos.forEach((p) => log(`system released: ${p.name} (${p.identifier})`));
  return projetos.map((p) => p.id);
}

async function listar(workspaceId: string) {
  const contas = await prisma.portalAccount.findMany({
    where: { workspaceId, deletedAt: null },
    include: { projects: { select: { project: { select: { identifier: true } } } } },
    orderBy: { name: "asc" },
  });
  if (!contas.length) return log("no portal account in this workspace.");
  log(`${contas.length} account(s):`);
  for (const c of contas) {
    const sistemas = c.projects.map((p) => p.project.identifier).join(", ") || "no system released";
    console.log(`  ${c.isActive ? "✓" : "✗"} ${c.email}  ${c.name}  [${sistemas}]`);
  }
}

async function main() {
  if (!WORKSPACE) encerrar("provide WORKSPACE=<workspace slug>.");

  const espaco = await prisma.workspace.findFirst({
    where: { slug: WORKSPACE, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!espaco) encerrar(`workspace "${WORKSPACE}" not found.`);

  if (LISTAR) return listar(espaco.id);
  if (!EMAIL) encerrar("provide EMAIL=<client email> (or LISTAR=true).");

  const existente = await prisma.portalAccount.findFirst({
    where: { workspaceId: espaco.id, email: EMAIL, deletedAt: null },
  });
  if (!existente && !SENHA) encerrar("a new account needs SENHA=<initial password>.");

  const dados: Record<string, unknown> = {};
  if (SENHA) dados.password = await Bun.password.hash(SENHA, { algorithm: "bcrypt", cost: 12 });
  if (NOME) dados.name = NOME;

  const conta = existente
    ? await prisma.portalAccount.update({ where: { id: existente.id }, data: { ...dados, isActive: true } })
    : await prisma.portalAccount.create({
        data: { workspaceId: espaco.id, email: EMAIL, name: NOME ?? EMAIL, password: dados.password as string },
      });
  log(`${existente ? "account updated" : "account created"}: ${conta.email} (${conta.name})`);

  // The system list provided replaces the previous one; omitted, it keeps the existing one.
  if (SISTEMAS !== undefined) {
    const projectIds = await resolverSistemas(espaco.id, SISTEMAS);
    await prisma.portalAccountProject.deleteMany({ where: { accountId: conta.id } });
    if (projectIds.length) {
      await prisma.portalAccountProject.createMany({
        data: projectIds.map((projectId) => ({ accountId: conta.id, projectId })),
        skipDuplicates: true,
      });
    }
  }

  log(`done — the client signs in at /portal?workspace=${WORKSPACE}`);
}

main()
  .catch((e) => {
    console.error("[portal-conta] failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
