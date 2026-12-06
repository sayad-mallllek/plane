/**
 * "Useful links" page: the addresses the team gives to customers, candidates
 * and the TV, gathered in one place. Read access for every workspace member; what changes
 * per person is how much they see (integrations and god mode).
 */
import { Elysia } from "elysia";
import { authPlugin } from "@middleware/auth";
import { readLinksUteis } from "@modules/links-uteis/links-uteis.service";
import { getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";

export const linksUteisModule = new Elysia({ prefix: "/workspaces/:slug/links-uteis" })
  .use(authPlugin)
  .get("/", async ({ params: { slug }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    return { grupos: await readLinksUteis(ws, user) };
  });
