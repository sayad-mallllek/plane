// Rules for entity registration: which fields the body may carry, how each
// is validated and how the entity is returned to the screen.

import prisma from "@db";
import { createFieldError } from "@utils/field-error";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ENTITY_INCLUDE = {
  representative: { select: { id: true, displayName: true } },
  relatedEntity: { select: { id: true, name: true, cnpj: true } },
} as const;

function iso(value: Date | null | undefined) {
  return value?.toISOString?.() ?? null;
}

/**
 * The rest of the API responds in snake_case (it is what the frontend `TEntity`
 * consumes); returning the raw Prisma object would make `entity_type`/`is_active`
 * arrive as `undefined` on the screen.
 */
export function entityDto(e: any) {
  return {
    id: e.id,
    name: e.name,
    entity_type: e.entityType ?? null,
    cnpj: e.cnpj ?? null,
    // With a third-party CNPJ, the one that counts for invoice and registration is the responsible entity's.
    effective_cnpj: e.usesThirdPartyCnpj ? (e.relatedEntity?.cnpj ?? null) : (e.cnpj ?? null),
    street: e.street ?? null,
    address_number: e.addressNumber ?? null,
    complement: e.complement ?? null,
    district: e.district ?? null,
    zip_code: e.zipCode ?? null,
    city: e.city ?? null,
    state: e.state ?? null,
    email: e.email ?? null,
    phone: e.phone ?? null,
    fax: e.fax ?? null,
    state_registration: e.stateRegistration ?? null,
    website: e.website ?? null,
    representative_id: e.representativeId ?? null,
    representative_name: e.representative?.displayName ?? null,
    related_entity_id: e.relatedEntityId ?? null,
    related_entity_name: e.relatedEntity?.name ?? null,
    uses_third_party_cnpj: e.usesThirdPartyCnpj ?? false,
    is_active: e.isActive,
    is_frozen: Boolean(e.frozenAt),
    frozen_at: iso(e.frozenAt),
    frozen_reason: e.frozenReason ?? null,
    legacy_id: e.legacyId ?? null,
    external_source: e.externalSource ?? null,
    external_id: e.externalId ?? null,
    workspace_id: e.workspaceId,
    created_at: iso(e.createdAt),
    updated_at: iso(e.updatedAt),
  };
}

export async function findEntityDto(workspaceId: string, entityId: string) {
  const entity = await prisma.entity.findFirst({
    where: { id: entityId, workspaceId, deletedAt: null },
    include: ENTITY_INCLUDE,
  });
  if (!entity) throw { status: 404, message: "Entity not found." };
  return entityDto(entity);
}

function readOptionalText(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

function readZipCode(value: unknown): string | null {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length !== 8) throw createFieldError("zip_code", "Enter the ZIP code with 8 digits.");
  return digits;
}

function readUuid(path: string, value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (!UUID_RE.test(text)) throw createFieldError(path, "Invalid selection.");
  return text;
}

// Free-text fields: API input -> column.
const TEXT_FIELDS: Record<string, string> = {
  name: "name",
  cnpj: "cnpj",
  street: "street",
  address_number: "addressNumber",
  complement: "complement",
  district: "district",
  city: "city",
  state: "state",
  email: "email",
  phone: "phone",
  fax: "fax",
  state_registration: "stateRegistration",
  website: "website",
  external_source: "externalSource",
  external_id: "externalId",
};

// Fields with their own rules.
const PARSED_FIELDS: Record<string, [string, (value: unknown) => unknown]> = {
  zip_code: ["zipCode", readZipCode],
  representative_id: ["representativeId", (v) => readUuid("representative_id", v)],
  related_entity_id: ["relatedEntityId", (v) => readUuid("related_entity_id", v)],
  entity_type: ["entityType", (v) => v ?? null],
  is_active: ["isActive", (v) => Boolean(v)],
  uses_third_party_cnpj: ["usesThirdPartyCnpj", (v) => Boolean(v)],
  legacy_id: ["legacyId", (v) => v ?? null],
};

/** Only carries what the body brought: on PATCH, an absent field is an untouched field. */
export function readEntityData(body: any): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [input, column] of Object.entries(TEXT_FIELDS)) {
    if (body[input] !== undefined) data[column] = readOptionalText(body[input]);
  }
  for (const [input, [column, parse]] of Object.entries(PARSED_FIELDS)) {
    if (body[input] !== undefined) data[column] = parse(body[input]);
  }
  return data;
}

async function requireRepresentative(workspaceId: string, userId: string) {
  const member = await prisma.workspaceMember.findFirst({
    where: { workspaceId, memberId: userId, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (!member) throw createFieldError("representative_id", "The representative must be a workspace member.");
}

async function requireRelatedEntity(workspaceId: string, relatedId: string, selfId: string | null) {
  if (relatedId === selfId) {
    throw createFieldError("related_entity_id", "An entity cannot be responsible for itself.");
  }
  const related = await prisma.entity.findFirst({
    where: { id: relatedId, workspaceId, deletedAt: null },
    select: { relatedEntityId: true },
  });
  if (!related) throw createFieldError("related_entity_id", "Invalid responsible entity.");
  if (selfId && related.relatedEntityId === selfId) {
    throw createFieldError("related_entity_id", "This entity is already responsible for the chosen entity.");
  }
}

type EntityState = { id: string | null; relatedEntityId: string | null; usesThirdPartyCnpj: boolean };

/** Rules that depend on the database or on the final state (body + current record). */
export async function requireValidEntityData(workspaceId: string, data: Record<string, any>, current: EntityState) {
  if (data.representativeId) await requireRepresentative(workspaceId, data.representativeId);
  if (data.relatedEntityId) await requireRelatedEntity(workspaceId, data.relatedEntityId, current.id);
  const relatedEntityId = data.relatedEntityId !== undefined ? data.relatedEntityId : current.relatedEntityId;
  const usesThirdParty = data.usesThirdPartyCnpj ?? current.usesThirdPartyCnpj;
  if (usesThirdParty && !relatedEntityId) {
    throw createFieldError("related_entity_id", "Enter the entity responsible for the CNPJ.");
  }
}
