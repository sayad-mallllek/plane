/**
 * Data access for the widget registry. Only queries and writes: who can do what
 * lives in the service, and the scope (global or the person's) in `widget.rules.ts`.
 */
import prisma from "@db";

/** The owner comes along: the "From users" tab shows who submitted it. */
const WITH_DONO = {
  ownerUser: { select: { id: true, displayName: true, email: true, firstName: true, lastName: true } },
} as const;

export type TNovoWidget = {
  name: string;
  description: string | null;
  version: string;
  author: string;
  entryFile: string;
  manifest: Record<string, unknown>;
  permissions: string[];
  storageKey: string;
  createdById: string;
  ownerUserId: string | null;
};

export const widgetDao = {
  findVivo(id: string) {
    return prisma.widget.findFirst({ where: { id, deletedAt: null }, include: WITH_DONO });
  },

  /** Same name and version in the same scope (global, or the same person). */
  findMesmaVersao(alvo: { name: string; version: string; ownerUserId: string | null }) {
    return prisma.widget.findFirst({ where: { ...alvo, deletedAt: null }, select: { id: true } });
  },

  /** The widget and the first line of the version history, together. */
  createWithVersao(novo: TNovoWidget) {
    return prisma.$transaction(async (tx) => {
      const widget = await tx.widget.create({
        // Submission is active right away: there is no approval queue.
        data: { ...novo, manifest: novo.manifest as any, status: "ACTIVE" },
        include: WITH_DONO,
      });
      await tx.widgetVersion.create({
        data: {
          widgetId: widget.id,
          version: novo.version,
          storageKey: novo.storageKey,
          manifest: novo.manifest as any,
        },
      });
      return widget;
    });
  },

  findPagina(where: Record<string, unknown>, skip: number, take: number) {
    return prisma.widget.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, include: WITH_DONO });
  },

  count(where: Record<string, unknown>) {
    return prisma.widget.count({ where });
  },

  setDono(id: string, ownerUserId: string | null) {
    return prisma.widget.update({ where: { id }, data: { ownerUserId }, include: WITH_DONO });
  },

  update(id: string, data: Record<string, unknown>) {
    return prisma.widget.update({ where: { id }, data, include: WITH_DONO });
  },

  findVersoes(widgetId: string) {
    return prisma.widgetVersion.findMany({ where: { widgetId }, orderBy: { createdAt: "desc" } });
  },

  softDelete(id: string) {
    return prisma.widget.update({ where: { id }, data: { deletedAt: new Date(), status: "ARCHIVED" } });
  },

  /** Active member of some active workspace: the one who can have own widgets. */
  async isMembroAtivo(userId: string) {
    const membro = await prisma.workspaceMember.findFirst({
      where: { memberId: userId, isActive: true, deletedAt: null, workspace: { deletedAt: null } },
      select: { id: true },
    });
    return membro !== null;
  },
};

export type WidgetDao = typeof widgetDao;
