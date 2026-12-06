/**
 * DAO for the home widget grid preferences: it only reads and writes the JSON in
 * `workspace_user_properties.display_filters`. The shape of what goes in and out is
 * the rule of `widgets.rules.ts`.
 */
import prisma from "@db";
import type { EscopoDaPessoa } from "@modules/home/painel.dao";

const onde = ({ workspaceId, userId }: EscopoDaPessoa) => ({ workspaceId_userId: { workspaceId, userId } });

export const widgetsDao = {
  async readDisplayFilters(escopo: EscopoDaPessoa): Promise<unknown> {
    const props = await prisma.workspaceUserProperties.findUnique({
      where: onde(escopo),
      select: { displayFilters: true },
    });
    return props?.displayFilters ?? {};
  },

  async saveDisplayFilters(escopo: EscopoDaPessoa, displayFilters: Record<string, unknown>): Promise<void> {
    const valor = displayFilters as object;
    await prisma.workspaceUserProperties.upsert({
      where: onde(escopo),
      update: { displayFilters: valor },
      create: { workspaceId: escopo.workspaceId, userId: escopo.userId, displayFilters: valor },
    });
  },
};

export type WidgetsDao = typeof widgetsDao;
