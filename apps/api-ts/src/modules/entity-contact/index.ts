import { Elysia } from "elysia";
import { authPlugin } from "@middleware/auth";
import prisma from "@db";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, auditDiff, recordAudit } from "@utils/audit";
import { paginate } from "@utils/pagination";
import { getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";
import { createFieldError } from "@utils/field-error";
import { requireWorkspaceAction } from "@utils/permission-checks";
import { EProjectAction } from "@utils/permissions";

// Reading is open to everyone: the Contacts menu is visible to the whole workspace.
// Writing requires INTAKE_CREATE — the permission of whoever opens a ticket. It covers
// Service, Quality, IT, Manager and Administrator (who register contacts when
// closing a service or on top of a technical visit) and leaves out the
// Viewer. A contact is a third party's personal data; the LGPD trail right below
// is only useful if there is someone to hold accountable.
const requireEscrita = (workspaceId: string, userId: string) =>
  requireWorkspaceAction(workspaceId, userId, EProjectAction.INTAKE_CREATE);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const INCLUDE_CONTATO = {
  entity: { select: { id: true, name: true } },
  type: { select: { id: true, name: true, isSystemUser: true } },
  projects: { select: { project: { select: { id: true, name: true, identifier: true } } } },
} as const;

function iso(valor: any) {
  if (!valor) return null;
  return valor instanceof Date ? valor.toISOString() : String(valor);
}

/** `birth_date` is just the date in the database (`@db.Date`); returning the whole instant would confuse the client. */
function isoData(valor: any) {
  return iso(valor)?.slice(0, 10) ?? null;
}

function onlyDigitos(valor: string) {
  return valor.replace(/\D/g, "");
}

/**
 * The chat matches the WhatsApp conversation by this field, so it needs the country code.
 * A Brazilian number arrives without the 55 (10 digits for landline, 11 for mobile) and this is where
 * it is added — the client never sends `phone_digits`.
 */
export function derivePhoneDigits(phone: unknown): string | null {
  const digitos = onlyDigitos(typeof phone === "string" ? phone : "");
  if (!digitos) return null;
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return digitos;
}

/** National part of the number: without the 55, when what remains still makes sense. */
function withoutDdi(digitos: string) {
  const cortado = digitos.startsWith("55") ? digitos.slice(2) : digitos;
  return cortado.length === 10 || cortado.length === 11 ? cortado : digitos;
}

/**
 * The phone is the key the chat uses to recognize who arrived through
 * WhatsApp: storing garbage here makes the client look like a stranger in every
 * conversation. The service desk accepted free text and received everything — from here on,
 * no. It applies to everyone who writes (screen, chat, mobile, script), not just
 * the form. Empty remains valid: the field is optional.
 *
 * The two fine rules (ninth digit, area code without a zero) only apply to NEW numbers.
 * The imported base has 77 mobile numbers without the 9 and 76 with a zeroed area code; applying them to
 * what is already stored would prevent opening an old contact just to fix the
 * name. A number that did not change passes; a number that changed falls under the current rule.
 */
function throwPhoneError(message: string): never {
  throw createFieldError("phone", message);
}

function requireTelefoneValido(phone: unknown, anterior?: string | null) {
  if (phone === null || phone === undefined || phone === "") return;
  const bruto = onlyDigitos(typeof phone === "string" ? phone : "");
  if (!bruto) return;
  const nacional = withoutDdi(bruto);
  // Length always applies: it is what prevents endless typing.
  if (nacional.length !== 10 && nacional.length !== 11) throwPhoneError("Phone must have 10 or 11 digits, including the area code.");

  const inalterado = anterior !== undefined && withoutDdi(onlyDigitos(anterior ?? "")) === nacional;
  if (inalterado) return;
  if (nacional.length === 11 && nacional[2] !== "9")
    throwPhoneError("An 11-digit mobile number must start with 9 after the area code.");
  if (nacional[0] === "0") throwPhoneError("Invalid area code.");
}

function normalizeUuid(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  if (!limpo) return null;
  if (!UUID_RE.test(limpo)) throw { status: 400, message: "Invalid identifier." };
  return limpo;
}

export function entityContactDto(c: any) {
  return {
    id: c.id,
    entity_id: c.entityId ?? null,
    entity_name: c.entity?.name ?? null,
    type_id: c.typeId ?? null,
    type_name: c.type?.name ?? null,
    is_system_user: c.type?.isSystemUser ?? false,
    user_id: c.userId ?? null,
    name: c.name,
    email: c.email ?? null,
    phone: c.phone ?? null,
    phone_digits: c.phoneDigits ?? null,
    photo: c.photo ?? null,
    birth_date: isoData(c.birthDate),
    is_active: c.isActive,
    receive_messages: c.receiveMessages,
    notes: c.notes ?? null,
    // Systems (projects) the person looks after at the client.
    project_ids: (c.projects ?? []).map((v: any) => v.project.id),
    projects: (c.projects ?? []).map((v: any) => v.project),
    legacy_id: c.legacyId ?? null,
    workspace_id: c.workspaceId,
    created_at: iso(c.createdAt),
    updated_at: iso(c.updatedAt),
  };
}

function entityContactTypeDto(t: any) {
  return {
    id: t.id,
    name: t.name,
    is_active: t.isActive,
    is_system_user: t.isSystemUser,
    sequence: t.sequence,
    legacy_id: t.legacyId ?? null,
    workspace_id: t.workspaceId,
    created_at: iso(t.createdAt),
    updated_at: iso(t.updatedAt),
  };
}

// Fields with personal content: the trail records THAT they changed, never the value —
// writing the old phone to the log would create a second copy of the data.
const CAMPOS_SENSIVEIS = new Set(["email", "phone", "phoneDigits", "birthDate", "photo", "notes"]);
const CAMPOS_AUDITADOS = ["name", "entityId", "typeId", "userId", "isActive", "receiveMessages", ...CAMPOS_SENSIVEIS];

/**
 * LGPD trail of the contact. `changes` carries only identifiers and flags;
 * personal fields enter as a field name in `metadata.campos_pessoais_alterados`.
 */
function auditAlteracao(before: any, after: any) {
  const alterados = CAMPOS_AUDITADOS.filter((campo) => {
    const de = before?.[campo];
    const para = after?.[campo];
    if (de instanceof Date && para instanceof Date) return de.getTime() !== para.getTime();
    return de !== para;
  });
  return {
    changes: auditDiff(
      before,
      after,
      alterados.filter((campo) => !CAMPOS_SENSIVEIS.has(campo))
    ),
    campos_pessoais_alterados: alterados.filter((campo) => CAMPOS_SENSIVEIS.has(campo)),
  };
}

const CAMPOS_SIMPLES: Record<string, string> = {
  name: "name",
  email: "email",
  photo: "photo",
  is_active: "isActive",
  receive_messages: "receiveMessages",
  notes: "notes",
};

const CAMPOS_UUID: Record<string, string> = {
  entity_id: "entityId",
  type_id: "typeId",
  user_id: "userId",
};

/** Only carries what the body brought: in PATCH, an absent field is an untouched field. */
function dadosDoCorpo(b: any, telefoneAnterior?: string | null) {
  const data: any = {};
  for (const [entrada, coluna] of Object.entries(CAMPOS_SIMPLES)) {
    if (b[entrada] !== undefined) data[coluna] = b[entrada];
  }
  for (const [entrada, coluna] of Object.entries(CAMPOS_UUID)) {
    if (b[entrada] !== undefined) data[coluna] = normalizeUuid(b[entrada]);
  }
  if (b.phone !== undefined) {
    requireTelefoneValido(b.phone, telefoneAnterior);
    data.phone = b.phone || null;
    data.phoneDigits = derivePhoneDigits(b.phone);
  }
  if (b.birth_date !== undefined) data.birthDate = b.birth_date ? new Date(b.birth_date) : null;
  return data;
}

/**
 * List of systems from the body: `undefined` when the field did not come (in PATCH,
 * keeps the current list). All must be live projects of this workspace.
 */
async function readProjectIds(workspaceId: string, value: unknown): Promise<string[] | undefined> {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw createFieldError("project_ids", "Select the systems.");
  const ids = [...new Set(value.map((v) => String(v ?? "").trim()).filter(Boolean))];
  const invalid = ids.some((id) => !UUID_RE.test(id));
  const found = invalid ? 0 : await prisma.project.count({ where: { id: { in: ids }, workspaceId, deletedAt: null } });
  if (found !== ids.length) throw createFieldError("project_ids", "Invalid system.");
  return ids;
}

/** Replaces the whole list of systems of the contact. */
function replaceContactProjects(tx: any, workspaceId: string, contactId: string, projectIds: string[]) {
  return [
    tx.entityContactProject.deleteMany({ where: { contactId, projectId: { notIn: projectIds } } }),
    tx.entityContactProject.createMany({
      data: projectIds.map((projectId) => ({ contactId, projectId, workspaceId })),
      skipDuplicates: true,
    }),
  ];
}

/** Entity and type must belong to the same workspace — the FK alone does not know that. */
async function validateReferencias(workspaceId: string, data: any) {
  if (data.entityId) {
    const entidade = await prisma.entity.findFirst({
      where: { id: data.entityId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!entidade) throw { status: 400, message: "Invalid entity." };
  }
  if (data.typeId) {
    const tipo = await prisma.entityContactType.findFirst({
      where: { id: data.typeId, workspaceId },
      select: { id: true },
    });
    if (!tipo) throw { status: 400, message: "Invalid contact type." };
  }
}

function filtrosDeContato(workspaceId: string, q: any) {
  const where: any = { workspaceId, deletedAt: null };
  if (q.entity_id) where.entityId = normalizeUuid(q.entity_id);
  if (q.type_id) where.typeId = normalizeUuid(q.type_id);
  if (q.is_active !== undefined) where.isActive = q.is_active === "true";
  if (q.has_phone !== undefined) where.phoneDigits = q.has_phone === "true" ? { not: null } : null;
  if (q.project_id) where.projects = { some: { projectId: normalizeUuid(q.project_id) } };

  const busca = typeof q.search === "string" ? q.search.trim() : "";
  if (busca) {
    // Phone is searched by digits: whoever types "(67) 99999-0000" must
    // find the record stored as "5567999990000".
    const digitos = onlyDigitos(busca);
    where.OR = [
      { name: { contains: busca, mode: "insensitive" } },
      { email: { contains: busca, mode: "insensitive" } },
      ...(digitos ? [{ phoneDigits: { contains: digitos } }] : []),
    ];
  }
  return where;
}

/**
 * Without `per_page`/`cursor` the listing answers a plain array — it is what the
 * selection screens consume; with either one, the paginated envelope of the other modules.
 */
async function listContatos(where: any, q: any) {
  const include = INCLUDE_CONTATO;
  const orderBy = { name: "asc" } as const;
  if (q.per_page === undefined && q.cursor === undefined) {
    const itens = await prisma.entityContact.findMany({ where, include, orderBy });
    return itens.map(entityContactDto);
  }
  return paginate({
    query: (skip, take) => prisma.entityContact.findMany({ where, skip, take, include, orderBy }),
    count: () => prisma.entityContact.count({ where }),
    cursor: q.cursor as string | undefined,
    perPage: q.per_page ? Number(q.per_page) : undefined,
    transform: (itens) => itens.map(entityContactDto),
  });
}

/** The listing answers a plain array or envelope; the trail records the total in both cases. */
function totalDaListagem(resposta: unknown) {
  return Array.isArray(resposta) ? resposta.length : ((resposta as any)?.total_count ?? 0);
}

const FILTROS_REGISTRADOS = ["entity_id", "type_id", "is_active", "has_phone", "project_id", "search"];

/** Only the known filters enter the trail — the rest of the query does not matter. */
function filtrosDaConsulta(query: any) {
  const usados: Record<string, unknown> = {};
  for (const filtro of FILTROS_REGISTRADOS) {
    if (query?.[filtro] !== undefined) usados[filtro] = query[filtro];
  }
  return usados;
}

type DuplicateMatch = "phone" | "email";

/**
 * Contacts of the workspace with the same phone or email. It is a warning, not a
 * lock: two people can share the city hall reception phone.
 */
async function findDuplicateContacts(workspaceId: string, q: any) {
  const phoneDigits = derivePhoneDigits(q.phone);
  const email = String(q.email ?? "")
    .trim()
    .toLowerCase();
  const criteria = [
    ...(phoneDigits ? [{ phoneDigits }] : []),
    ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : []),
  ];
  if (criteria.length === 0) return [];
  const excludeId = normalizeUuid(q.exclude_id);
  const found = await prisma.entityContact.findMany({
    where: { workspaceId, deletedAt: null, OR: criteria, ...(excludeId ? { id: { not: excludeId } } : {}) },
    include: { entity: { select: { name: true } } },
    orderBy: { name: "asc" },
    take: 10,
  });
  return found.map((c) => {
    const matches: DuplicateMatch[] = [];
    if (phoneDigits && c.phoneDigits === phoneDigits) matches.push("phone");
    if (email && c.email?.toLowerCase() === email) matches.push("email");
    return { id: c.id, name: c.name, entity_name: c.entity?.name ?? null, matches };
  });
}

export const entityContactModule = new Elysia({ prefix: "/workspaces/:slug" })
  .use(authPlugin)

  // Contacts ────────────────────────────────────────────────────────────────

  .get("/entity-contacts/", async ({ params: { slug }, user, query, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const resposta = await listContatos(filtrosDeContato(ws.id, query), query);
    // LGPD: querying a list of personal data is also processing.
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT,
      entityId: ws.id,
      action: AUDIT_ACTIONS.LIST,
      actor: user,
      headers,
      metadata: { total: totalDaListagem(resposta), filtros: filtrosDaConsulta(query) },
    });
    return resposta;
  })

  .post("/entity-contacts/", async ({ params: { slug }, body, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireEscrita(ws.id, user.id);
    const b = body as any;
    if (!b?.name || !String(b.name).trim()) {
      set.status = 400;
      return { detail: "Name is required." };
    }
    const data = dadosDoCorpo(b);
    await validateReferencias(ws.id, data);
    const projectIds = await readProjectIds(ws.id, b.project_ids);
    const contato = await prisma.entityContact.create({
      data: {
        ...data,
        name: String(b.name).trim(),
        workspaceId: ws.id,
        createdById: user.id,
        projects: { create: (projectIds ?? []).map((projectId) => ({ projectId, workspaceId: ws.id })) },
      },
      include: INCLUDE_CONTATO,
    });
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT,
      entityId: contato.id,
      action: AUDIT_ACTIONS.CREATE,
      actor: user,
      headers,
      metadata: { entity_id: contato.entityId, type_id: contato.typeId },
    });
    set.status = 201;
    return entityContactDto(contato);
  })

  .get("/entity-contacts/:contact_id/", async ({ params: { slug, contact_id }, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const contato = await prisma.entityContact.findFirst({
      where: { id: contact_id, workspaceId: ws.id, deletedAt: null },
      include: INCLUDE_CONTATO,
    });
    if (!contato) {
      set.status = 404;
      return { detail: "Not found." };
    }
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT,
      entityId: contato.id,
      action: AUDIT_ACTIONS.VIEW,
      actor: user,
      headers,
      metadata: { entity_id: contato.entityId },
    });
    return entityContactDto(contato);
  })

  .patch("/entity-contacts/:contact_id/", async ({ params: { slug, contact_id }, body, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireEscrita(ws.id, user.id);
    const b = body as any;
    if (b?.name !== undefined && !String(b.name ?? "").trim()) {
      set.status = 400;
      return { detail: "Name is required." };
    }
    const antes = await prisma.entityContact.findFirst({
      where: { id: contact_id, workspaceId: ws.id, deletedAt: null },
    });
    if (!antes) {
      set.status = 404;
      return { detail: "Not found." };
    }
    const data = dadosDoCorpo(b, antes.phone);
    if (data.name !== undefined) data.name = String(data.name).trim();
    await validateReferencias(ws.id, data);
    const projectIds = await readProjectIds(ws.id, b.project_ids);
    const projectWrites = projectIds ? replaceContactProjects(prisma, ws.id, contact_id, projectIds) : [];
    await prisma.$transaction([prisma.entityContact.update({ where: { id: contact_id }, data }), ...projectWrites]);
    const contato = await prisma.entityContact.findUniqueOrThrow({
      where: { id: contact_id },
      include: INCLUDE_CONTATO,
    });
    const trilha = auditAlteracao(antes, contato);
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT,
      entityId: contato.id,
      action: AUDIT_ACTIONS.UPDATE,
      actor: user,
      headers,
      changes: trilha.changes,
      metadata: { campos_pessoais_alterados: trilha.campos_pessoais_alterados },
    });
    return entityContactDto(contato);
  })

  .delete("/entity-contacts/:contact_id/", async ({ params: { slug, contact_id }, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireEscrita(ws.id, user.id);
    const contato = await prisma.entityContact.findFirst({
      where: { id: contact_id, workspaceId: ws.id, deletedAt: null },
      select: { id: true, entityId: true, typeId: true },
    });
    if (!contato) {
      set.status = 404;
      return { detail: "Not found." };
    }
    await prisma.entityContact.update({ where: { id: contact_id }, data: { deletedAt: new Date() } });
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT,
      entityId: contato.id,
      action: AUDIT_ACTIONS.DELETE,
      actor: user,
      headers,
      metadata: { entity_id: contato.entityId, type_id: contato.typeId, logica: true },
    });
    set.status = 204;
    return null;
  })

  // Duplicate warning ───────────────────────────────────────────────────────

  .get("/entity-contacts/duplicates/", async ({ params: { slug }, user, query, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const duplicates = await findDuplicateContacts(ws.id, query);
    // LGPD: the query returns third-party names, so it also enters the trail.
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT,
      entityId: ws.id,
      action: AUDIT_ACTIONS.LIST,
      actor: user,
      headers,
      metadata: { total: duplicates.length, motivo: "aviso_de_repetido" },
    });
    return duplicates;
  })

  // Shortcut from the entity ────────────────────────────────────────────────

  .get("/entities/:entity_id/contacts/", async ({ params: { slug, entity_id }, user, query, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const resposta = await listContatos({ ...filtrosDeContato(ws.id, query), entityId: entity_id }, query);
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT,
      entityId: ws.id,
      action: AUDIT_ACTIONS.LIST,
      actor: user,
      headers,
      metadata: { total: totalDaListagem(resposta), filtros: { ...filtrosDaConsulta(query), entity_id } },
    });
    return resposta;
  })

  // Contact types ───────────────────────────────────────────────────────────

  .get("/entity-contact-types/", async ({ params: { slug }, user, query, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const q = query as any;
    const where: any = { workspaceId: ws.id };
    if (q.is_active !== undefined) where.isActive = q.is_active === "true";
    if (q.is_system_user !== undefined) where.isSystemUser = q.is_system_user === "true";
    const orderBy = [{ sequence: "asc" }, { name: "asc" }] as const;
    const resposta =
      q.per_page === undefined && q.cursor === undefined
        ? (await prisma.entityContactType.findMany({ where, orderBy: [...orderBy] })).map(entityContactTypeDto)
        : await paginate({
            query: (skip, take) => prisma.entityContactType.findMany({ where, skip, take, orderBy: [...orderBy] }),
            count: () => prisma.entityContactType.count({ where }),
            cursor: q.cursor as string | undefined,
            perPage: q.per_page ? Number(q.per_page) : undefined,
            transform: (tipos) => tipos.map(entityContactTypeDto),
          });
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT_TYPE,
      entityId: ws.id,
      action: AUDIT_ACTIONS.LIST,
      actor: user,
      headers,
      metadata: { total: totalDaListagem(resposta) },
    });
    return resposta;
  })

  .post("/entity-contact-types/", async ({ params: { slug }, body, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireEscrita(ws.id, user.id);
    const b = body as any;
    const nome = String(b?.name ?? "").trim();
    if (!nome) {
      set.status = 400;
      return { detail: "Name is required." };
    }
    const duplicado = await prisma.entityContactType.findFirst({
      where: { workspaceId: ws.id, name: nome },
      select: { id: true },
    });
    if (duplicado) {
      set.status = 409;
      return { detail: "A type with this name already exists.", id: duplicado.id };
    }
    const tipo = await prisma.entityContactType.create({
      data: {
        workspaceId: ws.id,
        name: nome,
        isActive: b.is_active ?? true,
        isSystemUser: b.is_system_user ?? false,
        sequence: b.sequence ?? 0,
        legacyId: b.legacy_id ?? null,
      },
    });
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT_TYPE,
      entityId: tipo.id,
      action: AUDIT_ACTIONS.CREATE,
      actor: user,
      headers,
      metadata: { name: tipo.name },
    });
    set.status = 201;
    return entityContactTypeDto(tipo);
  })

  .patch("/entity-contact-types/:type_id/", async ({ params: { slug, type_id }, body, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireEscrita(ws.id, user.id);
    const b = body as any;
    const tipo = await prisma.entityContactType.findFirst({ where: { id: type_id, workspaceId: ws.id } });
    if (!tipo) {
      set.status = 404;
      return { detail: "Not found." };
    }
    const data: any = {};
    if (b.name !== undefined) {
      const nome = String(b.name ?? "").trim();
      if (!nome) {
        set.status = 400;
        return { detail: "Name is required." };
      }
      data.name = nome;
    }
    if (b.is_active !== undefined) data.isActive = b.is_active;
    if (b.is_system_user !== undefined) data.isSystemUser = b.is_system_user;
    if (b.sequence !== undefined) data.sequence = b.sequence;
    const atualizado = await prisma.entityContactType.update({ where: { id: type_id }, data });
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT_TYPE,
      entityId: atualizado.id,
      action: AUDIT_ACTIONS.UPDATE,
      actor: user,
      headers,
      changes: auditDiff(tipo, atualizado, ["name", "isActive", "isSystemUser", "sequence"]),
    });
    return entityContactTypeDto(atualizado);
  })

  .delete("/entity-contact-types/:type_id/", async ({ params: { slug, type_id }, user, set, headers }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireEscrita(ws.id, user.id);
    const tipo = await prisma.entityContactType.findFirst({
      where: { id: type_id, workspaceId: ws.id },
      select: { id: true, name: true },
    });
    if (!tipo) {
      set.status = 404;
      return { detail: "Not found." };
    }
    // A type has no soft delete in the model; the contacts that pointed
    // to it end up with a null `type_id` (FK with SetNull) instead of disappearing.
    await prisma.entityContactType.delete({ where: { id: type_id } });
    recordAudit({
      workspaceId: ws.id,
      entity: AUDIT_ENTITIES.ENTITY_CONTACT_TYPE,
      entityId: tipo.id,
      action: AUDIT_ACTIONS.DELETE,
      actor: user,
      headers,
      metadata: { name: tipo.name },
    });
    set.status = 204;
    return null;
  });
