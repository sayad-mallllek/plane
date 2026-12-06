# Fixes from the "New intranet tests" (11/16/2026)

Service/quality test document with 10 items and one question. What
changed and where.

| Item | What it was | What it is now |
|---|---|---|
| 1 | The URGENT strip showed tickets from other departments without saying where they were | Still shows all urgent ones; each shows `stage · department` (`modules/urgentes`) |
| 2 | The wiki suggestion opened the page in the wiki | Opens the document in the bulletin: `INFORME_DA_QUALITY_URL/document/<id>` |
| 3 | A pasted image did not upload; Quality was not alerted about a stalled client; triage without an entity | Upload required a link to the system (resolved by item 4); the "Stalled client: new request" notification becomes an on-screen alert (`use-aviso-de-chamado`); triage shows and fixes the entity |
| 4 | "It looks like you do not have access to this system" | **Import error**: every active member takes part in every system (`participacao-em-todo-sistema.service.ts` + backfill migration) |
| 5 and 7 | Decline without a reason and without a notice | Reason required (min. 10), becomes a comment and goes to the bell of whoever opened it; deciding triage requires `intake.review` on the server |
| 6 | "Add ticket" in the system's triage opened the old form | "New request" with the shared modal; old form removed |
| 8 | Opening without a number and without entity/description | Entity required (and description on the standalone one); confirmation with the annual number and a Copy button |
| 9 | Request list without a number | Annual number, `PROJ-N`, entity, stage and department |
| 10 | No guidance from the code of ethics | `ORIENTACAO_DA_ABERTURA` at the top of the request modal and the ticket modal |
| Question | What "Module" is for | It is the old "menu path": the field says "Module (system menu where it happens)" |

## Ticket department (items 1 and 9)

`modules/urgentes/setor-do-chamado.rules.ts`, all through the Roles matrix:

- triage: the lowest-level role with `intake.review` (today Quality);
- other stages: the owner's department when they own the stage (they may leave
  it); otherwise, the stage owners. The agent who opened it remains
  the owner and cannot make the ticket look like it is in Service.

## Import error (item 4)

`migrate-sac.ts` (step 7b) wrote the person×system link only for those who had a
message or responsibility in the system. In staging, 144 pairs were missing for
20 of the 34 internal people; ARH's main developer (1,965 comments
in RECURS) only had a link to COMPRA. In the legacy, nobody was tied to
a single system. Now `syncParticipacaoEmTodoSistema` runs when a system is created, when a
member joins and on the `sync-members` route; a deactivated link is not recreated.

# New intranet tests 3 (11/18/2026)

| Item | What it was | What it is now |
|---|---|---|
| Repeated systems | Two "Licitação", two "Recursos Humanos"... (desktop and web) identical in the selector; inactive ones showed up | Web (`categoria = 3` in the legacy) gets "Web" in the name ("Licitação Web", "GED Web (descontinuado)"); the 10 from the fixed list that the intranet hides are archived (`modules/project/sistema-do-legado.rules.ts`) |
| Stalled client notice | "Stalled client: Quality was notified…" | "Stalled client. The Quality Department was informed of the situation, with urgent priority." |
| Entity disappears on the ticket | Opened from the urgent strip or by link showed "Add entity" | The detail slice in the store (`buildIssueDoDetalhe`) did not carry `entity_id`/`entity` |
| Only the system acronym | "In system: RECUR1-7" | "Recursos Humanos · RECUR1-7" (`formatNumeroNoSistema` in `apps/web/helpers`): confirmation, urgent strip, request list, notifications, global search, visit tickets. Opening returns `project_name`; notification `data.issue.project_name`; palette `project__name` |
| Accept without an owner | In Review with only the agent | Whoever accepts joins the owners (the agent stays). `addResponsavel` in `@utils/vinculos-do-chamado` is the rule "whoever moves the stage becomes the owner", now also on accept; the response carries `assignee_ids` |
| How to send to development | "Comment before moving" only appeared when dragging | "Comment and move" next to Comment (`components/comments/movimentacao`): saves the comment and only then changes the stage. Outside triage |
| Technical visit selects | Opened behind the modal (div z-50, portal z-30) | `ModalCore` from `@plane/ui` |
| Stage far from the comment | First property | Last, right above the activity (detail and peek) |
| AI is slow and loses the text | Closing the peek midway lost the comment; an error also erased it | Registry `comentariosEmProcessamento` (MobX): the box shows "Processing the comment…", the peek asks before closing, the browser warns on leaving; the text only leaves the editor once saved |
| Urgent card | Strip with `border-red-300`, a class that does not exist (the theme zeroes the palette: `--color-*: initial`) | `danger-*` tokens, 2px border; board card with `border-priority-urgent` (`isPrioridadeUrgente`) |
| Triage | Opened on Completed for everyone | Whoever has `intake.review` opens on Pending (`readAbaPadraoDaTriagemGlobal`) |

## Legacy systems in staging

Already imported: `LEGACY_INTRANET_DB_URL=mysql://... DRY_RUN=1 bun run scripts/ajustar-sistemas-do-legado.ts`
shows the plan; without `DRY_RUN` it applies. It only renames those that still have the import name (the
legacy has a trailing space, "Licitação ", and the old import did not trim it) and never unarchives.
New import: apply `.claude/patches/testes3-migrate-sac.patch` to `migrate-sac.ts`
(gitignored). In the production legacy (192.168.100.250, `quality_site`) the 118 systems have
`status = 1`: there is no active column; the criterion is the fixed list in
`funcoesAjaxTickets.php`.

**Color pitfall:** default Tailwind palette classes (`red-300`, `gray-500`,
`yellow-100`) do not exist in this theme. Use the tokens (`danger-*`, `priority-urgent`,
`text-secondary`…) from `packages/tailwind-config/variables.css`.

## Round of 11/19/2026 (after test 3)

| Request | How it ended up |
|---|---|
| Reply on completion in rich text | `EditorDeResposta` (RichTextEditor without media); `POST portal-answers` accepts `resposta_html`, cleaned by `limparTextoDoCliente` |
| Pasted image in the request modal did not upload | The editor keeps the `uploadFile` from the 1st render (deps only `[editable]`); `buildImagensDaSolicitacao` reads the system by ref at upload time and warns when there is no system |
| Served / Not served | Completing leaves the request ACCEPTED (Completed tab); Served = status 3 with outcome; Not served (`POST .../nao-atendido/`, reason ≥ 10) goes back to pending Triage and notifies Quality. Allowed: whoever opened it, `intake.create` or `intake.review`. The client closing via the portal still closes it as served |
| Portal becomes a request for Service | Status **-3 In service**: notifies the Service department; `POST .../encaminhar/` (-3 → -2, notifies Quality) or `.../encerrar-no-atendimento/` (`resposta_html` ≥ 10, goes to the client, "Resolvida no atendimento", stays in the Triagem stage and off the board) |
| Ombudsman creates a request | Action `ouvidoria.criar_solicitacao` (default: whoever reads the ombudsman); `POST /ouvidoria/:id/solicitacao/` is born -3 assigned to the agent (`GET /atendentes/` = whoever has `intake.create`); `ouvidorias.solicitacao_issue_id`; the list shows status and case |
| `/banco` in the editor | Node `<banco-anexo data-envio>` (packages/editor) in rich text and in the comment (`slashCommandAdditionalOptions`, the comment gets "/" only with that item). Search and download through Plane (`modules/banco-anexo`), with the `backup-manager` plugin permissions sent by the server: whoever sees the ticket downloads, but only a backup attached in a system text. New link on every click (the backup server token changes hourly) |

**`/banco` pitfall:** needs `PLUGIN_BRIDGE_SECRET` in api-ts and the `backup-manager` plugin active with `allowDownload`. The plugin writes `log_download_bkp` with user 0 for every download coming from Plane.
