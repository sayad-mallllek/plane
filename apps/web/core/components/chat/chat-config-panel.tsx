/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { observer } from "mobx-react";
import { useCallback, useEffect, useState } from "react";
// plane imports
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// hooks
import { useMember } from "@/hooks/store/use-member";
// services
import { chatApi } from "@/services/chat.service";
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import { AbaDeEncerramento } from "@/components/chat/aba-de-encerramento";
import { ConfigDeTelefonia } from "@/components/chat/ligacoes/config-de-telefonia";
import { PassoDeAcao } from "@/components/chat/passo-de-acao";
import { useDestinosDoRobo } from "@/hooks/use-destinos-do-robo";
import { AbaDeFrases } from "@/components/chat/atendente/aba-de-frases";
import { CalendarioDeFeriados } from "@/components/chat/atendente/calendario-de-feriados";
import { Search } from "lucide-react";
import { CampoDoChat, CartaoDoChat } from "@/components/chat/cartao-do-chat";
import { type AbaDaConfiguracao, buildAbasDaConfiguracao } from "@/components/chat/permissoes-do-atendimento";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";

type Tab = AbaDaConfiguracao;

const ok = (m: string) => setToast({ type: TOAST_TYPE.SUCCESS, title: "Saved", message: m });
const err = (e: any) => setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: e?.detail || "Failed." });

const inputCls =
  "w-full rounded-lg border border-subtle bg-layer-1 px-3 py-2 text-13 text-primary outline-none transition-colors placeholder:text-placeholder focus:border-accent-strong";
const btn =
  "rounded-lg bg-accent-primary px-4 py-2 text-13 font-medium text-on-color transition-colors hover:bg-accent-primary-hover";
const btnGhost =
  "rounded-lg border border-subtle px-3 py-1.5 text-13 text-secondary transition-colors hover:bg-layer-1";

export const ChatConfigPanel = observer(function ChatConfigPanel({ slug, apiUrl }: { slug: string; apiUrl: string }) {
  const [abaEscolhida, setAbaEscolhida] = useState<Tab | null>(null);
  const api = chatApi(apiUrl);
  // Each tab asks for its chat action (chat.configurar or chat.frases_do_espaco).
  const { can } = useMyWorkspaceActions(slug);
  const TABS = buildAbasDaConfiguracao(can);
  const tab = TABS.find((t) => t.key === abaEscolhida)?.key ?? TABS[0]?.key;

  // workspace members for queue/schedule assignment
  const {
    workspace: { workspaceMemberIds, getWorkspaceMemberDetails },
  } = useMember();
  const members = (workspaceMemberIds ?? [])
    .map((id) => getWorkspaceMemberDetails(id))
    .filter(Boolean)
    .map((m: any) => ({ id: m.member.id, name: m.member.display_name || m.member.email, email: m.member.email ?? "" }));

  return (
    <div className="flex h-full w-full flex-col">
      <nav className="flex gap-1 overflow-x-auto border-b border-subtle px-4 py-2.5">
        {TABS.map((tabDef) => (
          <button
            key={tabDef.key}
            onClick={() => setAbaEscolhida(tabDef.key)}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-13 transition-colors ${
              tab === tabDef.key
                ? "bg-accent-subtle font-medium text-accent-primary"
                : "text-secondary hover:bg-layer-1 hover:text-primary"
            }`}
          >
            {tabDef.label}
          </button>
        ))}
      </nav>
      <div className="flex-1 overflow-y-auto bg-layer-1">
        <div className="mx-auto w-full max-w-4xl p-6">
          {tab === "messages" && <MessagesTab slug={slug} api={api} />}
          {tab === "menu" && <MenuTab slug={slug} api={api} />}
          {tab === "queues" && <QueuesTab slug={slug} api={api} members={members} />}
          {tab === "flows" && <FlowsTab slug={slug} api={api} />}
          {tab === "schedules" && <SchedulesTab slug={slug} api={api} apiUrl={apiUrl} />}
          {tab === "frases" && <AbaDeFrases slug={slug} apiUrl={apiUrl} />}
          {tab === "encerramento" && <AbaDeEncerramento slug={slug} apiUrl={apiUrl} />}
          {tab === "attendants" && <AttendantsTab slug={slug} api={api} members={members} />}
          {tab === "provider" && <ProviderTab slug={slug} api={api} />}
          {tab === "telefonia" && <ConfigDeTelefonia slug={slug} apiUrl={apiUrl} />}
        </div>
      </div>
    </div>
  );
});

// ── Messages (BotConfig) ──────────────────────────────────────────────────────
type CampoDaMensagem = { key: string; label: string; dica?: string };
type GrupoDeMensagens = { titulo: string; descricao: string; campos: CampoDaMensagem[] };

const GRUPOS_DE_MENSAGENS: GrupoDeMensagens[] = [
  {
    titulo: "Welcome",
    descricao: "What the bot says when the conversation starts.",
    campos: [
      { key: "welcomeMessage", label: "Initial message" },
      { key: "menuHeader", label: "Menu header" },
      { key: "askNameMessage", label: "Ask for name" },
      { key: "confirmContactMessage", label: "Confirm contact", dica: "{name}" },
    ],
  },
  {
    titulo: "Waiting and inactivity",
    descricao: "Notices for those who are waiting or stopped responding.",
    campos: [
      { key: "noAttendantsMessage", label: "No agents" },
      { key: "idlePromptMessage", label: "10-minute inactivity" },
      { key: "idleCloseMessage", label: "Closing due to inactivity", dica: "{protocol}" },
    ],
  },
  {
    titulo: "Closing",
    descricao: "Message sent when the service ends.",
    campos: [{ key: "closedMessage", label: "Closing", dica: "{protocol}" }],
  },
];

function MessagesTab({ slug, api }: { slug: string; api: ReturnType<typeof chatApi> }) {
  const [cfg, setCfg] = useState<any>(null);
  useEffect(() => {
    api.getBot(slug).then(setCfg).catch(err);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  if (!cfg) return <div className="text-sm text-secondary">Loading…</div>;
  return (
    <div className="flex flex-col gap-5">
      {GRUPOS_DE_MENSAGENS.map((grupo) => (
        <CartaoDoChat key={grupo.titulo} titulo={grupo.titulo} descricao={grupo.descricao}>
          <div className="grid gap-4 md:grid-cols-2">
            {grupo.campos.map((f) => (
              <CampoDoChat key={f.key} rotulo={f.label} dica={f.dica}>
                <textarea
                  className={`${inputCls} min-h-20 resize-y`}
                  rows={3}
                  value={cfg[f.key] ?? ""}
                  onChange={(e) => setCfg({ ...cfg, [f.key]: e.target.value })}
                />
              </CampoDoChat>
            ))}
          </div>
        </CartaoDoChat>
      ))}
      <CartaoDoChat titulo="Distribution" descricao="Weight of each criterion in choosing the agent.">
        <div className="grid gap-4 md:grid-cols-2">
          <CampoDoChat rotulo="Weight α, active conversations">
            <input
              type="number"
              step="0.1"
              className={inputCls}
              value={cfg.routingAlpha ?? 1}
              onChange={(e) => setCfg({ ...cfg, routingAlpha: Number(e.target.value) })}
            />
          </CampoDoChat>
          <CampoDoChat rotulo="Beta weight, today's services">
            <input
              type="number"
              step="0.1"
              className={inputCls}
              value={cfg.routingBeta ?? 0.5}
              onChange={(e) => setCfg({ ...cfg, routingBeta: Number(e.target.value) })}
            />
          </CampoDoChat>
        </div>
      </CartaoDoChat>
      <div className="sticky bottom-0 -mx-6 flex justify-end border-t border-subtle bg-surface-1/90 px-6 py-3 backdrop-blur">
        <button
          className={btn}
          onClick={() =>
            api
              .saveBot(slug, cfg)
              .then(() => ok("Messages updated."))
              .catch(err)
          }
        >
          Save messages
        </button>
      </div>
    </div>
  );
}

// ── Menu options ──────────────────────────────────────────────────────────────
function MenuTab({ slug, api }: { slug: string; api: ReturnType<typeof chatApi> }) {
  const [items, setItems] = useState<any[]>([]);
  const [queues, setQueues] = useState<any[]>([]);
  const [flows, setFlows] = useState<any[]>([]);
  const load = useCallback(() => {
    api.listMenu(slug).then(setItems).catch(err);
    api
      .listQueues(slug)
      .then(setQueues)
      .catch(() => {});
    api
      .listFlows(slug)
      .then(setFlows)
      .catch(() => {});
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  const save = (it: any) =>
    api
      .updateMenu(slug, it.id, {
        key: it.key,
        label: it.label,
        action: it.action,
        queue_id: it.queueId,
        flow_id: it.flowId,
        message: it.message,
        order: it.order,
      })
      .then(() => ok("Option saved."))
      .catch(err);
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      {items.map((it, idx) => (
        <div key={it.id} className="flex flex-wrap items-end gap-2 rounded-md border border-subtle p-2">
          <Field label="Key" w="w-16">
            <input className={inputCls} value={it.key} onChange={(e) => upd(setItems, idx, { key: e.target.value })} />
          </Field>
          <Field label="Label" w="flex-1">
            <input
              className={inputCls}
              value={it.label}
              onChange={(e) => upd(setItems, idx, { label: e.target.value })}
            />
          </Field>
          <Field label="Action" w="w-32">
            <SelectPesquisavel
              value={it.action}
              onChange={(valor) => upd(setItems, idx, { action: valor })}
              opcoes={[
                { value: "queue", label: "Queue" },
                { value: "flow", label: "Flow" },
                { value: "message", label: "Message" },
              ]}
            />
          </Field>
          {it.action === "queue" && (
            <Field label="Queue" w="w-40">
              <SelectPesquisavel
                value={it.queueId ?? ""}
                onChange={(valor) => upd(setItems, idx, { queueId: valor })}
                opcoes={queues.map((q: any) => ({ value: q.id, label: q.name }))}
                opcaoVazia={{ value: "", label: "—" }}
                searchPlaceholder="Search queue"
              />
            </Field>
          )}
          {it.action === "flow" && (
            <Field label="Flow" w="w-40">
              <SelectPesquisavel
                value={it.flowId ?? ""}
                onChange={(valor) => upd(setItems, idx, { flowId: valor })}
                opcoes={flows.map((f: any) => ({ value: f.id, label: f.name }))}
                opcaoVazia={{ value: "", label: "—" }}
                searchPlaceholder="Search flow"
              />
            </Field>
          )}
          {it.action === "message" && (
            <Field label="Message" w="flex-1">
              <input
                className={inputCls}
                value={it.message ?? ""}
                onChange={(e) => upd(setItems, idx, { message: e.target.value })}
              />
            </Field>
          )}
          <button className={btnGhost} onClick={() => save(it)}>
            Save
          </button>
          <button className={btnGhost} onClick={() => api.deleteMenu(slug, it.id).then(load).catch(err)}>
            Delete
          </button>
        </div>
      ))}
      <button
        className={btn + " self-start"}
        onClick={() =>
          api
            .createMenu(slug, {
              key: String(items.length + 1),
              label: "New option",
              action: "queue",
              order: items.length,
            })
            .then(load)
            .catch(err)
        }
      >
        + Add option
      </button>
    </div>
  );
}

type Membro = { id: string; name: string; email: string };

/**
 * Choosing agents from a list of hundreds of people.
 *
 * Before, the two tabs dumped ALL members as little round buttons -
 * a wall of names several screens tall, with no search and no separation of who
 * had already been chosen. Worse: the legacy has repeated accounts, so five rows
 * "Amanda Cristina da Silva Carvalho" looked identical and there was no way to tell
 * which to tick. Hence the e-mail under the name.
 */
function SeletorDeAtendentes({
  membros,
  selecionados,
  onAlternar,
}: {
  membros: Membro[];
  selecionados: Set<string>;
  onAlternar: (id: string) => void;
}) {
  const [busca, setBusca] = useState("");
  const termo = busca.trim().toLowerCase();
  const casa = (m: Membro) => !termo || `${m.name} ${m.email}`.toLowerCase().includes(termo);
  // Chosen first: they are few and it is what you check on opening the screen.
  const escolhidos = membros.filter((m) => selecionados.has(m.id));
  const restantes = membros.filter((m) => !selecionados.has(m.id) && casa(m));

  return (
    <div className="rounded-md border border-subtle">
      <div className="flex items-center gap-2 border-b border-subtle px-3 py-2">
        <Search className="size-3.5 shrink-0 text-secondary" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Search person by name or e-mail"
          className="w-full bg-transparent text-13 outline-none placeholder:text-secondary"
        />
        <span className="shrink-0 text-11 text-secondary">
          {escolhidos.length} of {membros.length}
        </span>
      </div>

      {escolhidos.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-subtle px-3 py-2">
          {escolhidos.map((m) => (
            <button
              key={m.id}
              onClick={() => onAlternar(m.id)}
              title={`Remove ${m.name}`}
              className="flex items-center gap-1 rounded-full border border-accent-subtle bg-accent-subtle px-2 py-0.5 text-11 text-accent-primary"
            >
              {m.name}
              <span aria-hidden>×</span>
            </button>
          ))}
        </div>
      )}

      <div className="max-h-64 overflow-y-auto">
        {restantes.length === 0 ? (
          <p className="px-3 py-4 text-center text-12 text-secondary">
            {termo ? `Nobody matching "${busca}".` : "Everyone is already in this queue."}
          </p>
        ) : (
          restantes.map((m) => (
            <button
              key={m.id}
              onClick={() => onAlternar(m.id)}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-layer-1"
            >
              <span className="min-w-0">
                <span className="block truncate text-13">{m.name}</span>
                <span className="block truncate text-11 text-secondary">{m.email}</span>
              </span>
              <span className="shrink-0 text-11 text-accent-primary">add</span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

// ── Queues + members ──────────────────────────────────────────────────────────
function QueuesTab({ slug, api, members }: { slug: string; api: ReturnType<typeof chatApi>; members: Membro[] }) {
  const [queues, setQueues] = useState<any[]>([]);
  const [name, setName] = useState("");
  const load = useCallback(() => {
    api.listQueues(slug).then(setQueues).catch(err);
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  const toggleMember = (q: any, userId: string) => {
    const current = new Set((q.members ?? []).map((m: any) => m.userId));
    if (current.has(userId)) current.delete(userId);
    else current.add(userId);
    api
      .setQueueMembers(slug, q.id, Array.from(current) as string[])
      .then(load)
      .then(() => ok("Agents updated."))
      .catch(err);
  };
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <div className="flex gap-2">
        <input className={inputCls} placeholder="New queue" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          className={btn}
          onClick={() =>
            name.trim() &&
            api
              .createQueue(slug, name.trim())
              .then(() => {
                setName("");
                load();
              })
              .catch(err)
          }
        >
          Create
        </button>
      </div>
      {queues.map((q) => (
        <div key={q.id} className="rounded-md border border-subtle p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-medium">{q.name}</span>
            <button className={btnGhost} onClick={() => api.deleteQueue(slug, q.id).then(load).catch(err)}>
              Delete
            </button>
          </div>
          <SeletorDeAtendentes
            membros={members}
            selecionados={new Set((q.members ?? []).map((x: any) => x.userId as string))}
            onAlternar={(id) => toggleMember(q, id)}
          />
        </div>
      ))}
    </div>
  );
}

// ── Flows (visual step builder, no JSON) ──────────────────────────────────────
const STEP_LABELS: Record<string, string> = {
  message: "Send message",
  ask: "Ask and save the answer",
  queue: "Forward to queue",
  close: "Thank and close",
  action: "Run action (ombudsman, résumé, e-mail)",
};
function FlowsTab({ slug, api }: { slug: string; api: ReturnType<typeof chatApi> }) {
  const [flows, setFlows] = useState<any[]>([]);
  const [queues, setQueues] = useState<any[]>([]);
  const { destinos } = useDestinosDoRobo(api, slug);
  const load = useCallback(() => {
    api
      .listFlows(slug)
      .then((fs: any[]) => setFlows(fs.map((f) => ({ ...f, steps: Array.isArray(f.steps) ? f.steps : [] }))))
      .catch(err);
    api
      .listQueues(slug)
      .then(setQueues)
      .catch(() => {});
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);

  const setSteps = (fi: number, steps: any[]) => upd(setFlows, fi, { steps });

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-12 text-secondary">
        Build the flow in steps — e.g.: <b>Complaint</b> → "Ask and save the answer" (Describe your complaint) →
        "Thank and close".
      </p>
      {flows.map((f, fi) => (
        <div key={f.id} className="rounded-lg border border-subtle p-3">
          <div className="mb-2 flex items-center gap-2">
            <input
              className={inputCls}
              value={f.name}
              onChange={(e) => upd(setFlows, fi, { name: e.target.value })}
              placeholder="Flow name"
            />
            <button className={btnGhost} onClick={() => api.deleteFlow(slug, f.id).then(load).catch(err)}>
              Delete
            </button>
          </div>
          <div className="flex flex-col gap-2">
            {(f.steps ?? []).map((step: any, si: number) => (
              <div key={si} className="flex flex-wrap items-center gap-2 rounded-md bg-layer-1 p-2">
                <span className="text-12 text-tertiary">{si + 1}.</span>
                <SelectPesquisavel
                  value={step.type}
                  onChange={(valor) =>
                    setSteps(
                      fi,
                      f.steps.map((s: any, i: number) => (i === si ? { type: valor } : s))
                    )
                  }
                  opcoes={Object.entries(STEP_LABELS).map(([v, l]) => ({ value: v, label: l as string }))}
                  className="w-56"
                />
                {(step.type === "message" || step.type === "ask" || step.type === "close") && (
                  <input
                    className={inputCls + " min-w-[12rem] flex-1"}
                    placeholder={step.type === "close" ? "Closing message (optional)" : "Text"}
                    value={step.text ?? ""}
                    onChange={(e) =>
                      setSteps(
                        fi,
                        f.steps.map((s: any, i: number) => (i === si ? { ...s, text: e.target.value } : s))
                      )
                    }
                  />
                )}
                {step.type === "ask" && (
                  <input
                    className={inputCls + " w-36"}
                    placeholder="Save as (e.g.: text)"
                    value={step.saveAs ?? ""}
                    onChange={(e) =>
                      setSteps(
                        fi,
                        f.steps.map((s: any, i: number) => (i === si ? { ...s, saveAs: e.target.value } : s))
                      )
                    }
                  />
                )}
                {step.type === "action" && (
                  <PassoDeAcao
                    passo={step}
                    destinos={destinos}
                    onChange={(passo) =>
                      setSteps(
                        fi,
                        f.steps.map((s: any, i: number) => (i === si ? passo : s))
                      )
                    }
                  />
                )}
                {step.type === "queue" && (
                  <SelectPesquisavel
                    value={step.queueId ?? ""}
                    onChange={(valor) =>
                      setSteps(
                        fi,
                        f.steps.map((s: any, i: number) => (i === si ? { ...s, queueId: valor } : s))
                      )
                    }
                    opcoes={queues.map((q: any) => ({ value: q.id, label: q.name }))}
                    opcaoVazia={{ value: "", label: "Select the queue…" }}
                    searchPlaceholder="Search queue"
                    className="w-44"
                  />
                )}
                <button
                  className={btnGhost}
                  title="Remove step"
                  onClick={() =>
                    setSteps(
                      fi,
                      f.steps.filter((_: any, i: number) => i !== si)
                    )
                  }
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <button
              className={btnGhost}
              onClick={() => setSteps(fi, [...(f.steps ?? []), { type: "message", text: "" }])}
            >
              + Etapa
            </button>
            <button
              className={btn}
              onClick={() =>
                api
                  .updateFlow(slug, f.id, { name: f.name, steps: f.steps })
                  .then(() => ok("Flow saved."))
                  .catch(err)
              }
            >
              Save flow
            </button>
          </div>
        </div>
      ))}
      <button
        className={btn + " self-start"}
        onClick={() => api.createFlow(slug, { name: "New flow", steps: [] }).then(load).catch(err)}
      >
        + New flow
      </button>
    </div>
  );
}

// ── Company-wide business hours (not per attendant) ───────────────────────────
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function SchedulesTab({ slug, api, apiUrl }: { slug: string; api: ReturnType<typeof chatApi>; apiUrl: string }) {
  const [hours, setHours] = useState<any[]>([]);
  const [breaks, setBreaks] = useState<any[]>([]);
  const [outsideMsg, setOutsideMsg] = useState("");
  useEffect(() => {
    api
      .getBot(slug)
      .then((cfg: any) => {
        setHours(Array.isArray(cfg.businessHours) ? cfg.businessHours : []);
        setBreaks(Array.isArray(cfg.businessBreaks) ? cfg.businessBreaks : []);
        setOutsideMsg(cfg.outsideHoursMessage ?? "");
      })
      .catch(err);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  const addRow = (list: any[], set: any) => set([...list, { weekday: 1, start_time: "08:00", end_time: "18:00" }]);
  const norm = (l: any[]) =>
    l.map((x) => ({ weekday: Number(x.weekday), start_time: x.start_time, end_time: x.end_time }));
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-12 text-secondary">
        Business hours of the company (applies to all agents). Empty = always open.
      </p>
      <Rows title="Service hours" list={hours} set={setHours} addRow={addRow} />
      <Rows title="Breaks (lunch, etc.)" list={breaks} set={setBreaks} addRow={addRow} />
      <label className="text-sm">
        <span className="mb-1 block text-13 text-secondary">Out-of-hours message</span>
        <textarea className={inputCls} rows={2} value={outsideMsg} onChange={(e) => setOutsideMsg(e.target.value)} />
      </label>
      <button
        className={btn + " self-start"}
        onClick={() =>
          api
            .saveBot(slug, {
              businessHours: norm(hours),
              businessBreaks: norm(breaks),
              outsideHoursMessage: outsideMsg,
            })
            .then(() => ok("Hours saved."))
            .catch(err)
        }
      >
        Save
      </button>
      <CalendarioDeFeriados slug={slug} apiUrl={apiUrl} />
    </div>
  );
}
function Rows({ title, list, set, addRow }: any) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-13 font-medium">{title}</span>
        <button className={btnGhost} onClick={() => addRow(list, set)}>
          + Linha
        </button>
      </div>
      {list.map((row: any, idx: number) => (
        <div key={idx} className="mb-1 flex items-center gap-2">
          <SelectPesquisavel
            value={String(row.weekday)}
            onChange={(valor) => upd(set, idx, { weekday: valor })}
            opcoes={WD.map((w: string, i: number) => ({ value: String(i), label: w }))}
            className="w-24"
            searchable={false}
          />
          <input
            type="time"
            className={inputCls + " w-28"}
            value={row.start_time}
            onChange={(e) => upd(set, idx, { start_time: e.target.value })}
          />
          <input
            type="time"
            className={inputCls + " w-28"}
            value={row.end_time}
            onChange={(e) => upd(set, idx, { end_time: e.target.value })}
          />
          <button className={btnGhost} onClick={() => set(list.filter((_: any, i: number) => i !== idx))}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

// ── Attendant visibility (admin only) ─────────────────────────────────────────
function AttendantsTab({ slug, api, members }: { slug: string; api: ReturnType<typeof chatApi>; members: Membro[] }) {
  const [invisible, setInvisible] = useState<Set<string>>(new Set());
  useEffect(() => {
    api
      .listAttendantStatus(slug)
      .then((rows) => setInvisible(new Set(rows.filter((r) => r.is_invisible).map((r) => r.user_id))))
      .catch(err);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  const toggle = (userId: string) => {
    const next = !invisible.has(userId);
    api
      .setAttendantVisibility(slug, userId, next)
      .then(() => {
        setInvisible((prev) => {
          const s = new Set(prev);
          if (next) s.add(userId);
          else s.delete(userId);
          return s;
        });
        ok(next ? "Agent invisible." : "Agent visible.");
      })
      .catch(err);
  };
  const [busca, setBusca] = useState("");
  const termo = busca.trim().toLowerCase();
  // Only those who are invisible + whatever the search asks for: listing all 282 people
  // at once, all "Visible", is a wall that says nothing.
  const visiveis = members.filter(
    (m) => invisible.has(m.id) || (termo && `${m.name} ${m.email}`.toLowerCase().includes(termo))
  );

  return (
    <div className="flex max-w-xl flex-col gap-2">
      <p className="text-12 text-secondary">An invisible agent does not receive new chats, even when connected.</p>
      <div className="flex items-center gap-2 rounded-md border border-subtle px-3 py-2">
        <Search className="size-3.5 shrink-0 text-secondary" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Search person by name or e-mail"
          className="w-full bg-transparent text-13 outline-none placeholder:text-secondary"
        />
        <span className="shrink-0 text-11 text-secondary">{invisible.size} invisible</span>
      </div>
      {visiveis.length === 0 && (
        <p className="rounded-md border border-dashed border-subtle px-3 py-6 text-center text-12 text-secondary">
          {termo ? `Nobody matching "${busca}".` : "Nobody is invisible. Search for someone to make them invisible."}
        </p>
      )}
      {visiveis.map((m) => (
        <div key={m.id} className="flex items-center justify-between gap-3 rounded-md border border-subtle p-2">
          <span className="min-w-0">
            <span className="block truncate text-13">{m.name}</span>
            <span className="block truncate text-11 text-secondary">{m.email}</span>
          </span>
          <button
            onClick={() => toggle(m.id)}
            className={`shrink-0 rounded-full border px-3 py-1 text-12 ${invisible.has(m.id) ? "border-danger-strong text-danger-primary" : "border-subtle text-secondary"}`}
          >
            {invisible.has(m.id) ? "Invisible" : "Visible"}
          </button>
        </div>
      ))}
    </div>
  );
}

// ── Provider (Z-API) ──────────────────────────────────────────────────────────
function ProviderTab({ slug, api }: { slug: string; api: ReturnType<typeof chatApi> }) {
  const [cfg, setCfg] = useState<any>({ provider: "zapi", is_active: false });
  useEffect(() => {
    api
      .getProvider(slug)
      .then((r: any) => setCfg({ ...r, token: "", client_token: "", webhook_token: undefined }))
      .catch(err);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  return (
    <div className="flex max-w-md flex-col gap-3">
      <Field label="Base URL">
        <input
          className={inputCls}
          value={cfg.base_url ?? ""}
          onChange={(e) => setCfg({ ...cfg, base_url: e.target.value })}
          placeholder="https://api.z-api.io"
        />
      </Field>
      <Field label="Instance ID">
        <input
          className={inputCls}
          value={cfg.instance_id ?? ""}
          onChange={(e) => setCfg({ ...cfg, instance_id: e.target.value })}
        />
      </Field>
      <Field label="Token">
        <input
          className={inputCls}
          value={cfg.token ?? ""}
          onChange={(e) => setCfg({ ...cfg, token: e.target.value })}
          placeholder={cfg.has_token ? "•••• (kept if empty)" : ""}
        />
      </Field>
      <Field label="Client-Token">
        <input
          className={inputCls}
          value={cfg.client_token ?? ""}
          onChange={(e) => setCfg({ ...cfg, client_token: e.target.value })}
          placeholder={cfg.client_token === true ? "•••• (kept if empty)" : ""}
        />
      </Field>
      {/* Optional: when filled in, the webhook only accepts whoever sends the same value. */}
      <Field label="Webhook token">
        <input
          className={inputCls}
          value={cfg.webhook_token ?? ""}
          onChange={(e) => setCfg({ ...cfg, webhook_token: e.target.value })}
          placeholder={cfg.has_webhook_token ? "•••• (kept if empty)" : "Optional"}
        />
      </Field>
      <label className="text-sm flex items-center gap-2">
        <input
          type="checkbox"
          checked={!!cfg.is_active}
          onChange={(e) => setCfg({ ...cfg, is_active: e.target.checked })}
        />{" "}
        Active
      </label>
      <p className="text-12 text-secondary">
        Z-API webhook: <code>/chat-api/providers/zapi/webhook/{slug}/</code>. With a token, send it in the Client-Token header
        or add <code>?token=</code> to the address.
      </p>
      <button
        className={btn + " self-start"}
        onClick={() =>
          api
            .saveProvider(slug, {
              provider: "zapi",
              base_url: cfg.base_url,
              instance_id: cfg.instance_id,
              ...(cfg.token ? { token: cfg.token } : {}),
              ...(cfg.client_token ? { client_token: cfg.client_token } : {}),
              ...(cfg.webhook_token ? { webhook_token: cfg.webhook_token } : {}),
              is_active: cfg.is_active,
            })
            .then(() => ok("Provider saved."))
            .catch(err)
        }
      >
        Save
      </button>
    </div>
  );
}

// ── small helpers ─────────────────────────────────────────────────────────────
function Field({ label, w, children }: { label: string; w?: string; children: React.ReactNode }) {
  return (
    <label className={`text-sm ${w ?? ""}`}>
      <span className="mb-1 block text-12 text-secondary">{label}</span>
      {children}
    </label>
  );
}
function upd(set: any, idx: number, patch: any) {
  set((prev: any[]) => prev.map((x, i) => (i === idx ? { ...x, ...patch } : x)));
}
