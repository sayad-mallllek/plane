# Client portal: parity with the legacy `suporte/` (W10)

Date: 2026-09-22 · Worker W10. Full portal doc: `apps/api-ts/PORTAL.md`.
Reference legacy: `/home/mateusseiboth/dev/php/siteintranet/suporte` (routes in
`config/routing.json`, `src/Controller/ServiceDesk/*`, `views/ServiceDesk/chamado*.twig`).

## What was added

| Legacy (Service Desk)                         | Here                                                              |
| --------------------------------------------- | ----------------------------------------------------------------- |
| `service-desk-envia-mensagem-chamado`         | `POST /portal/api/solicitacoes/:id/interacoes` (rich editor + attachments) |
| `service-desk-encerrar-chamado`               | `POST /portal/api/solicitacoes/:id/encerrar`                      |
| `service-desk-nova-iterecao` (reopen)         | `POST /portal/api/solicitacoes/:id/reabrir` (reason required)     |
| `service-desk-enviar-avaliacao`               | `POST /portal/api/solicitacoes/:id/avaliacao`                     |
| `service-desk-lista-visitas-tecnicas`         | `GET /portal/api/visitas?situacao=abertas|efetivadas|vencidas`    |
| `service-desk-visita-tecnica-relatorio`       | `GET /portal/api/visitas/:id`                                     |
| accounts only via API/script                  | _Settings > Client portal_ (`portal.manage`)                      |
| "open ticket" / talk to support               | was already "Open request"; nothing new                           |

## Where everything lives

- `apps/api-ts/src/modules/portal/regras-do-cliente.ts`: PURE. `readAcoesDoCliente`
  (reply/close/reopen/rate), target state when reopening and closing, rating scales,
  interaction text. The page and the route use the same result (`acoes`).
- `interacoes.ts`: the four actions. `conversa.ts`: comment markers.
  `avaliacao.ts`: portal and team DTO. `visitas.ts` (pure) + `visitas-do-cliente.ts`.
  `contas-admin.ts` (pure) + `contas-admin.service.ts`. `index.ts` stayed thin.
- Web: `app/(all)/[workspaceSlug]/(settings)/settings/(workspace)/portal/`,
  `core/components/portal/contas/*` (rules tested in `portal-conta-rules.test.ts`),
  `core/components/portal/portal-do-chamado.tsx` (in the detail's `main-content.tsx`),
  `core/services/portal-contas.service.ts`, `core/hooks/use-portal-contas.ts`.

## Decisions (do not re-derive)

1. **No message table.** What the client writes is `issue_comments` with
   `external_source = "portal_cliente"`, `external_id` = type (`interacao`, `reabertura`,
   `encerramento`), `access = "EXTERNAL"`, null `actor_id`. `serializeComment` gives the name
   "Conta (cliente)" via `issue.portalRequest.account` (added to `COMMENT_INCLUDE`).
2. **The portal only shows what was written FOR the client**: `portal_cliente`,
   `portal_resposta` and `portal_resposta_anterior` comments. Never an internal comment, whatever the
   `access`. That is why the team cannot yet reply "midway" (see open items).
3. **Close** = state "Concluído" (Done) + team reply dismissed (marker `portal_resposta`
   / `dispensada`). **Reopen** = "Em Análise" (In Review) + the current reply/dismissal becomes
   `portal_resposta_anterior` + the current rating gets `superseded_at`. That way the pending
   queue (query derived from `resposta.ts`) asks again at the next completion without
   touching the query.
4. **The client's state change does not go through the transition matrix** (the client has no
   role). Fixed, conservative target; trail with null `actor_id`. `acompanharSolicitacao`
   and `notifyInteracaoDoCliente` accept a null author.
5. **One rating per completion**, table `portal_evaluations`
   (migration `20260922201000_portal_avaliacao_do_cliente`). Scales are the same as the service desk's.
6. **Visits: only from the account's entity.** An account without an entity sees nothing. Never a cancelled one.
   Summary/completion only in "Aguardando Assinatura" (Awaiting Signature) or "Concluída" (Completed).
7. **Reset password on screen**: link by email when SMTP exists (reuses `sendPortalResetLink`
   from `senha.ts`, the same as "forgot my password"), otherwise a 12-character temporary
   password returned ONCE. The admin can force the temporary one (`modo: "provisoria"`).
   `GET portal-accounts` returns `email_enabled` so the screen knows which button to enable (someone
   with only `portal.manage` cannot read `/email-config/`).
8. **Reply attachment** carries `attributes.interacao` and counts toward that reply's limit.

## Open items

- The team replying to the client while the ticket is still open (the legacy had "answered").
  Today only the reply on completion (`portal-answers`) reaches the portal. Natural path: an
  action on the comment to mark `portal_resposta` without requiring completion.
- The "Opened via portal / Rating" card is on the ticket detail (`main-content.tsx`),
  not in the peek.
- Aggregated ratings report (average per system/agent): not done.
- Reopening by the team (moving out of Concluído on the board) does not archive the rating or the
  reply; only the client's reopening does that.
