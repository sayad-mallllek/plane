/**
 * Responsáveis (contacts) — the real people inside the client (city hall,
 * council). This is the official registry, in `entity_contacts`, and it is how the chat
 * knows who it is talking to on WhatsApp.
 *
 * The table belongs to the main API (api-ts): the schema and migration are there.
 * Access here is raw SQL — exactly as the chat already does with `projects`,
 * `users` and `workspace_members`. Declaring the model in the chat Prisma schema
 * would create a SECOND definition of the same table: on the first column that
 * api-ts changed, the chat would break at runtime with nothing touched here,
 * and a chat `prisma migrate diff` would start proposing changes to a table that
 * is not its own.
 *
 * Reminder that applies to the whole file: the chat `workspaceId` is the workspace
 * SLUG; `entity_contacts.workspace_id` is the UUID. Every path goes through
 * `workspaceIdDoSlug`.
 */

import { randomUUID } from "crypto";
import prisma from "@db";

export type Responsavel = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  phoneDigits: string | null;
  entityId: string | null;
  entityName: string | null;
  typeId: string | null;
  /** Profile photo (copy of the WhatsApp one made by the chat; see src/atendente/foto.ts). */
  photo: string | null;
};

export type DadosDoResponsavel = {
  /** When given, updates this record instead of searching/creating. */
  id?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  entityId?: string | null;
  typeId?: string | null;
};

const CAMPOS = `ec.id::text AS id,
                ec.name AS name,
                ec.email AS email,
                ec.phone AS phone,
                ec.phone_digits AS "phoneDigits",
                ec.entity_id::text AS "entityId",
                e.name AS "entityName",
                ec.type_id::text AS "typeId",
                ec.photo AS photo`;

/** Marks the origin of the record created when the conversation closed. */
const ORIGEM_CHAT = "chat";

export function onlyDigitos(valor?: string | null): string {
  return (valor ?? "").replace(/\D/g, "");
}

/**
 * Same rule as the Responsáveis contract: digits only, with country code 55 when the
 * number comes in the Brazilian format without it (10 or 11 digits).
 */
export function telefoneWithDdi(valor?: string | null): string {
  const digitos = onlyDigitos(valor);
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return digitos;
}

/**
 * The ninth digit is the biggest source of "not found": WhatsApp delivers
 * 55 DD 9XXXXXXXX and the registry inherited from the service desk often stored
 * 55 DD XXXXXXXX — or the other way around. We search all plausible forms
 * of the SAME number, with and without country code.
 */
export function variantesDeTelefone(valor?: string | null): string[] {
  const comDdi = telefoneWithDdi(valor);
  if (comDdi.length < 10) return [];

  const variantes = new Set<string>([comDdi]);
  const local = comDdi.startsWith("55") ? comDdi.slice(2) : comDdi;
  variantes.add(local);

  const semNono = local.length === 11 && local[2] === "9" ? `${local.slice(0, 2)}${local.slice(3)}` : null;
  const comNono = local.length === 10 ? `${local.slice(0, 2)}9${local.slice(2)}` : null;
  for (const alternativa of [semNono, comNono]) {
    if (!alternativa) continue;
    variantes.add(alternativa);
    variantes.add(`55${alternativa}`);
  }
  return [...variantes];
}

/** Workspace UUID from the slug (the identifier the chat uses). */
export async function workspaceIdDoSlug(slug: string): Promise<string | null> {
  const linhas = (await prisma.$queryRaw`
    SELECT id::text AS id FROM workspaces WHERE slug = ${slug} AND deleted_at IS NULL LIMIT 1
  `) as Array<{ id: string }>;
  return linhas[0]?.id ?? null;
}

async function findOne(workspaceId: string, condicao: string, ...valores: unknown[]): Promise<Responsavel | null> {
  const linhas = await prisma.$queryRawUnsafe<Responsavel[]>(
    `SELECT ${CAMPOS}
       FROM entity_contacts ec
       LEFT JOIN entities e ON e.id = ec.entity_id
      WHERE ec.workspace_id = $1::uuid
        AND ec.deleted_at IS NULL
        AND ${condicao}
      ORDER BY ec.updated_at DESC
      LIMIT 1`,
    workspaceId,
    ...valores
  );
  return linhas[0] ?? null;
}

export async function findResponsavelPorId(slug: string, id: string): Promise<Responsavel | null> {
  try {
    const workspaceId = await workspaceIdDoSlug(slug);
    if (!workspaceId) return null;
    return await findOne(workspaceId, "ec.id = $2::uuid", id);
  } catch (e) {
    console.error("[responsaveis] lookup by id", e);
    return null;
  }
}

/**
 * Who owns this WhatsApp number. Active records only: a contact
 * who left the agency must not be addressed by name as if they still spoke
 * for it.
 *
 * Never throws: a failure here must not block the bot greeting — the
 * conversation continues, just without the name.
 */
export async function findResponsavelPorTelefone(slug: string, telefone?: string | null): Promise<Responsavel | null> {
  const variantes = variantesDeTelefone(telefone);
  if (!variantes.length) return null;
  try {
    const workspaceId = await workspaceIdDoSlug(slug);
    if (!workspaceId) return null;
    const marcadores = variantes.map((_, i) => `$${i + 2}`).join(", ");
    return await findOne(workspaceId, `ec.is_active = true AND ec.phone_digits IN (${marcadores})`, ...variantes);
  } catch (e) {
    console.error("[responsaveis] lookup by phone", e);
    return null;
  }
}

async function createResponsavel(
  slug: string,
  dados: DadosDoResponsavel,
  criadoPorId?: string | null
): Promise<Responsavel | null> {
  const nome = (dados.name ?? "").trim();
  if (!nome) return null;
  const workspaceId = await workspaceIdDoSlug(slug);
  if (!workspaceId) return null;

  const id = randomUUID();
  const telefone = (dados.phone ?? "").trim() || null;
  await prisma.$executeRawUnsafe(
    `INSERT INTO entity_contacts
       (id, created_at, updated_at, created_by_id, workspace_id, entity_id, type_id,
        name, email, phone, phone_digits, external_source)
     VALUES ($1::uuid, now(), now(), $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, $8, $9, $10)`,
    id,
    criadoPorId ?? null,
    workspaceId,
    dados.entityId ?? null,
    dados.typeId ?? null,
    nome,
    (dados.email ?? "").trim() || null,
    telefone,
    telefoneWithDdi(telefone) || null,
    ORIGEM_CHAT
  );
  return findOne(workspaceId, "ec.id = $2::uuid", id);
}

/** Columns that accept a direct update, as `[column, cast]`. */
const ATUALIZAVEIS: Array<[keyof DadosDoResponsavel, string, string]> = [
  ["name", "name", ""],
  ["email", "email", ""],
  ["entityId", "entity_id", "::uuid"],
  ["typeId", "type_id", "::uuid"],
];

export async function updateResponsavel(
  slug: string,
  id: string,
  dados: DadosDoResponsavel
): Promise<Responsavel | null> {
  const workspaceId = await workspaceIdDoSlug(slug);
  if (!workspaceId) return null;

  const atribuicoes: string[] = [];
  const valores: unknown[] = [];
  const assign = (coluna: string, valor: unknown, cast = "") => {
    valores.push(valor);
    atribuicoes.push(`${coluna} = $${valores.length}${cast}`);
  };

  for (const [campo, coluna, cast] of ATUALIZAVEIS) {
    const valor = typeof dados[campo] === "string" ? (dados[campo] as string).trim() : dados[campo];
    if (valor) assign(coluna, valor, cast);
  }
  const telefone = (dados.phone ?? "").trim();
  if (telefone) {
    assign("phone", telefone);
    assign("phone_digits", telefoneWithDdi(telefone) || null);
  }
  if (!atribuicoes.length) return findOne(workspaceId, "ec.id = $2::uuid", id);

  valores.push(id, workspaceId);
  await prisma.$executeRawUnsafe(
    `UPDATE entity_contacts
        SET ${atribuicoes.join(", ")}, updated_at = now()
      WHERE id = $${valores.length - 1}::uuid AND workspace_id = $${valores.length}::uuid`,
    ...valores
  );
  return findOne(workspaceId, "ec.id = $2::uuid", id);
}

/**
 * Saves the conversation contact: updates the referenced record, else the one with the
 * same phone, and only creates when nobody actually exists.
 *
 * This order enforces the product rule — "if the client has no record,
 * it goes to that record" — without filling `entity_contacts` with twins on every
 * conversation from the same number.
 */
export async function saveResponsavel(
  slug: string,
  dados: DadosDoResponsavel,
  criadoPorId?: string | null
): Promise<Responsavel | null> {
  try {
    const existente = dados.id
      ? await findResponsavelPorId(slug, dados.id)
      : await findResponsavelPorTelefone(slug, dados.phone);
    if (existente) return await updateResponsavel(slug, existente.id, dados);
    return await createResponsavel(slug, dados, criadoPorId);
  } catch (e) {
    console.error("[responsaveis] write", e);
    return null;
  }
}
