// Freeze and unfreeze. One strategy per target type; the history (who,
// when, why) is common and lives in freeze_events.
//
//  - entity:  the workspace entity. Also switches off the contacts and portal
//             accounts that were on and records WHICH ones; unfreezing switches
//             on only those (whoever was already inactive stays inactive).
//  - member:  the person's link to ONE workspace. The account can still sign in and the
//             other workspaces do not change.
//  - account: the whole account (instance admin). Blocks login and drops
//             the sessions; it does not belong to any workspace.

import prisma from "@db";
import type { Prisma } from "@prisma/client";
import { createFieldError } from "@utils/field-error";

type Tx = Prisma.TransactionClient;

export const FREEZE_SUBJECTS = { ENTITY: "entity", MEMBER: "member", ACCOUNT: "account" } as const;
export type FreezeSubjectKind = (typeof FREEZE_SUBJECTS)[keyof typeof FREEZE_SUBJECTS];

export const FREEZE_ACTIONS = { FREEZE: "freeze", UNFREEZE: "unfreeze" } as const;
export type FreezeAction = (typeof FREEZE_ACTIONS)[keyof typeof FREEZE_ACTIONS];

export type FreezeAffected = { contact_ids?: string[]; portal_account_ids?: string[] };

export type FreezeRequest = {
  kind: FreezeSubjectKind;
  /** Null when freezing the account. */
  workspaceId: string | null;
  subjectId: string;
  actorId: string;
  reason: string | null;
};

type FreezeStrategy = {
  /** Checks that the target exists and can be frozen by the requester. */
  require: (request: FreezeRequest) => Promise<void>;
  /** Marks as frozen; returns `null` if it was already frozen. */
  freeze: (tx: Tx, request: FreezeRequest) => Promise<FreezeAffected | null>;
  /** Removes the freeze; returns `false` if it was not frozen. */
  unfreeze: (tx: Tx, request: FreezeRequest, affected: FreezeAffected) => Promise<boolean>;
};

export const MAX_REASON_LENGTH = 500;

const ALREADY_FROZEN = { status: 409, message: "Already frozen." };
const NOT_FROZEN = { status: 409, message: "Not frozen." };

// ── Entity ────────────────────────────────────────────────────────────────────

async function requireEntity({ workspaceId, subjectId }: FreezeRequest) {
  const entity = await prisma.entity.findFirst({
    where: { id: subjectId, workspaceId: workspaceId ?? undefined, deletedAt: null },
    select: { id: true },
  });
  if (!entity) throw { status: 404, message: "Entity not found." };
}

async function freezeEntity(tx: Tx, { subjectId: entityId, reason }: FreezeRequest): Promise<FreezeAffected | null> {
  const marked = await tx.entity.updateMany({
    where: { id: entityId, frozenAt: null },
    data: { frozenAt: new Date(), frozenReason: reason },
  });
  if (marked.count === 0) return null;
  const contacts = await tx.entityContact.findMany({
    where: { entityId, isActive: true, deletedAt: null },
    select: { id: true },
  });
  const accounts = await tx.portalAccount.findMany({
    where: { entityId, isActive: true, deletedAt: null },
    select: { id: true },
  });
  const contactIds = contacts.map((c) => c.id);
  const accountIds = accounts.map((a) => a.id);
  await tx.entityContact.updateMany({ where: { id: { in: contactIds } }, data: { isActive: false } });
  await tx.portalAccount.updateMany({ where: { id: { in: accountIds } }, data: { isActive: false } });
  return { contact_ids: contactIds, portal_account_ids: accountIds };
}

async function unfreezeEntity(tx: Tx, { subjectId: entityId }: FreezeRequest, affected: FreezeAffected) {
  const cleared = await tx.entity.updateMany({
    where: { id: entityId, frozenAt: { not: null } },
    data: { frozenAt: null, frozenReason: null },
  });
  if (cleared.count === 0) return false;
  await tx.entityContact.updateMany({
    where: { id: { in: affected.contact_ids ?? [] }, entityId, deletedAt: null },
    data: { isActive: true },
  });
  await tx.portalAccount.updateMany({
    where: { id: { in: affected.portal_account_ids ?? [] }, entityId, deletedAt: null },
    data: { isActive: true },
  });
  return true;
}

// ── Workspace link ────────────────────────────────────────────────────────────

function requireNotSelf({ subjectId, actorId }: FreezeRequest) {
  if (subjectId === actorId) throw createFieldError("member", "You cannot freeze your own user.");
}

async function requireMember(request: FreezeRequest) {
  requireNotSelf(request);
  const member = await prisma.workspaceMember.findFirst({
    where: { workspaceId: request.workspaceId ?? undefined, memberId: request.subjectId, deletedAt: null },
    select: { id: true },
  });
  if (!member) throw { status: 404, message: "Member not found." };
}

async function freezeMember(tx: Tx, { workspaceId, subjectId, reason }: FreezeRequest) {
  const marked = await tx.workspaceMember.updateMany({
    where: { workspaceId: workspaceId ?? undefined, memberId: subjectId, deletedAt: null, frozenAt: null },
    data: { frozenAt: new Date(), frozenReason: reason, isActive: false },
  });
  return marked.count === 0 ? null : {};
}

async function unfreezeMember(tx: Tx, { workspaceId, subjectId }: FreezeRequest) {
  const cleared = await tx.workspaceMember.updateMany({
    where: { workspaceId: workspaceId ?? undefined, memberId: subjectId, deletedAt: null, frozenAt: { not: null } },
    data: { frozenAt: null, frozenReason: null, isActive: true },
  });
  return cleared.count > 0;
}

// ── Whole account ─────────────────────────────────────────────────────────────

async function requireAccount(request: FreezeRequest) {
  requireNotSelf(request);
  const user = await prisma.user.findFirst({
    where: { id: request.subjectId, deletedAt: null },
    select: { id: true },
  });
  if (!user) throw { status: 404, message: "User not found." };
}

async function freezeAccount(tx: Tx, { subjectId, reason }: FreezeRequest) {
  const now = new Date();
  // `tokenUpdatedAt` immediately drops all open sessions (see utils/session.ts).
  const marked = await tx.user.updateMany({
    where: { id: subjectId, frozenAt: null },
    data: { frozenAt: now, frozenReason: reason, isActive: false, tokenUpdatedAt: now },
  });
  return marked.count === 0 ? null : {};
}

async function unfreezeAccount(tx: Tx, { subjectId }: FreezeRequest) {
  const cleared = await tx.user.updateMany({
    where: { id: subjectId, frozenAt: { not: null }, deletedAt: null },
    data: { frozenAt: null, frozenReason: null, isActive: true },
  });
  return cleared.count > 0;
}

const STRATEGIES: Record<FreezeSubjectKind, FreezeStrategy> = {
  entity: { require: requireEntity, freeze: freezeEntity, unfreeze: unfreezeEntity },
  member: { require: requireMember, freeze: freezeMember, unfreeze: unfreezeMember },
  account: { require: requireAccount, freeze: freezeAccount, unfreeze: unfreezeAccount },
};

export function readFreezeReason(value: unknown, required: boolean): string | null {
  const reason = String(value ?? "").trim();
  if (reason.length > MAX_REASON_LENGTH) {
    throw createFieldError("reason", `The reason can be up to ${MAX_REASON_LENGTH} characters.`);
  }
  if (!reason && required) throw createFieldError("reason", "Provide the reason for the freeze.");
  return reason || null;
}

function recordFreezeEvent(tx: Tx, request: FreezeRequest, action: FreezeAction, affected: FreezeAffected) {
  return tx.freezeEvent.create({
    data: {
      workspaceId: request.workspaceId,
      subjectKind: request.kind,
      subjectId: request.subjectId,
      action,
      reason: request.reason,
      actorId: request.actorId,
      affected,
    },
  });
}

export async function applyFreeze(request: FreezeRequest): Promise<FreezeAffected> {
  const strategy = STRATEGIES[request.kind];
  await strategy.require(request);
  return prisma.$transaction(async (tx) => {
    const affected = await strategy.freeze(tx, request);
    if (!affected) throw ALREADY_FROZEN;
    await recordFreezeEvent(tx, request, FREEZE_ACTIONS.FREEZE, affected);
    return affected;
  });
}

async function findLastFreezeAffected(tx: Tx, request: FreezeRequest): Promise<FreezeAffected> {
  const last = await tx.freezeEvent.findFirst({
    where: {
      workspaceId: request.workspaceId,
      subjectKind: request.kind,
      subjectId: request.subjectId,
      action: FREEZE_ACTIONS.FREEZE,
    },
    orderBy: { createdAt: "desc" },
    select: { affected: true },
  });
  return (last?.affected ?? {}) as FreezeAffected;
}

export async function applyUnfreeze(request: FreezeRequest): Promise<FreezeAffected> {
  const strategy = STRATEGIES[request.kind];
  await strategy.require(request);
  return prisma.$transaction(async (tx) => {
    const affected = await findLastFreezeAffected(tx, request);
    if (!(await strategy.unfreeze(tx, request, affected))) throw NOT_FROZEN;
    await recordFreezeEvent(tx, request, FREEZE_ACTIONS.UNFREEZE, affected);
    return affected;
  });
}

/** History of the target, newest to oldest, with the name of who did it. */
export async function listFreezeEvents(workspaceId: string | null, kind: FreezeSubjectKind, subjectId: string) {
  const events = await prisma.freezeEvent.findMany({
    where: { workspaceId, subjectKind: kind, subjectId },
    orderBy: { createdAt: "desc" },
  });
  const actorIds = [...new Set(events.map((e) => e.actorId).filter((id): id is string => Boolean(id)))];
  const actors = await prisma.user.findMany({
    where: { id: { in: actorIds } },
    select: { id: true, displayName: true },
  });
  const names = new Map(actors.map((a) => [a.id, a.displayName]));
  return events.map((e) => ({
    id: e.id,
    action: e.action,
    reason: e.reason,
    actor_id: e.actorId,
    actor_name: e.actorId ? (names.get(e.actorId) ?? null) : null,
    created_at: e.createdAt.toISOString(),
  }));
}
