/**
 * Renderers of the reports on the milestones per stage: tickets by user,
 * weekly summary, returned, ticket log and balance. Plus the sections that
 * extend "by system", "by type", "visits" and "time spent".
 */
import { useState } from "react";
import { useChamadosDoUsuario } from "@/hooks/use-report";
import type { ReportFilters } from "@/services/reports.service";
import {
  buildPaginacao,
  buildResumoDoUsuario,
  buildRotuloDaAmostra,
  buildRotuloVerTodos,
  isAmostraParcial,
  readTotalDoUsuario,
} from "./chamados-por-usuario";
import { EmptyHint, KpiCard, KpiGrid, ReportTable, SectionTitle, fmtHours, type Column } from "./ui";

const fmtData = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-US") : "—");
const fmtDataHora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-US") : "—");

/** Yearly number first (N-YYYY); the PROJ-123 comes below, smaller. */
export function ChamadoRef({ row }: { row: { ticket_number?: string | null; identifier?: string | null } }) {
  return (
    <span className="flex flex-col leading-tight">
      <span className="font-medium text-primary">{row.ticket_number ?? row.identifier ?? "—"}</span>
      {row.ticket_number && row.identifier && <span className="text-11 text-tertiary">{row.identifier}</span>}
    </span>
  );
}

const colunaChamado: Column<any> = { key: "ref", header: "Ticket", render: (r) => <ChamadoRef row={r} /> };
const colunaTitulo: Column<any> = {
  key: "name",
  header: "Title",
  render: (r) => <span className="line-clamp-2">{r.name}</span>,
};

const marcoComAutor = (em: string | null, por: string | null) => (
  <span className="flex flex-col leading-tight">
    <span>{fmtData(em)}</span>
    {por && <span className="text-11 text-tertiary">{por}</span>}
  </span>
);

// ── Tickets by user (milestones) ──────────────────────────────────────────────

/** What the screen needs to fetch a person's full list. */
export type TContextoDoRelatorio = { slug?: string; params?: ReportFilters };

export type TRendererDeRelatorio = (props: { data: any; contexto?: TContextoDoRelatorio }) => JSX.Element;

const COLUNAS_DOS_MARCOS: Column<any>[] = [
  colunaChamado,
  colunaTitulo,
  { key: "project", header: "System" },
  { key: "tipo_label", header: "Type" },
  { key: "state", header: "Stage" },
  { key: "atribuido", header: "Assigned", render: (r) => fmtData(r.marcos.atribuido_em) },
  { key: "inicio", header: "IT start", render: (r) => fmtData(r.marcos.inicio_ti_em) },
  {
    key: "finalizado",
    header: "IT finished",
    render: (r) => marcoComAutor(r.marcos.finalizado_ti_em, r.marcos.finalizado_ti_por),
  },
  {
    key: "homologado",
    header: "Approved",
    render: (r) => marcoComAutor(r.marcos.homologado_em, r.marcos.homologado_por),
  },
  { key: "encerrado", header: "Closed", render: (r) => fmtData(r.marcos.encerrado_em) },
  { key: "devolucoes", header: "Returns", align: "right", render: (r) => r.marcos.devolucoes },
];

const botaoDaPagina =
  "rounded border border-subtle px-2 py-1 text-11 text-secondary hover:text-primary disabled:opacity-40";

/**
 * A person in the report. Closed, it shows the sample that came with the listing;
 * open, it fetches that person's tickets page by page. Only the visible rows
 * are mounted: the whole list exceeds 40 thousand tickets.
 */
function ChamadosDoUsuario({ usuario, contexto }: { usuario: any; contexto?: TContextoDoRelatorio }) {
  const [aberto, setAberto] = useState(false);
  const [pagina, setPagina] = useState(1);
  const { data, isLoading } = useChamadosDoUsuario(
    contexto?.slug,
    usuario.user_id,
    contexto?.params ?? {},
    pagina,
    aberto
  );

  const linhas = aberto ? (data?.chamados ?? []) : usuario.chamados;
  const paginacao = buildPaginacao(data?.total ?? readTotalDoUsuario(usuario), pagina, data?.per_page);
  const parcial = isAmostraParcial(usuario);

  return (
    <div className="print-avoid-break">
      <SectionTitle hint={buildResumoDoUsuario(usuario)}>{usuario.name}</SectionTitle>
      {!aberto && parcial && (
        <div data-print-hide className="mb-2 flex items-center gap-3">
          <span className="text-11 text-tertiary">{buildRotuloDaAmostra(usuario)}</span>
          <button onClick={() => setAberto(true)} className="text-11 text-accent-primary hover:underline">
            {buildRotuloVerTodos(usuario)}
          </button>
        </div>
      )}
      {aberto && isLoading && !data && <p className="mb-2 text-11 text-tertiary">Loading tickets...</p>}
      <ReportTable columns={COLUNAS_DOS_MARCOS} rows={linhas} />
      {aberto && (
        <div data-print-hide className="mt-2 flex items-center gap-2">
          <button onClick={() => setPagina((p) => p - 1)} disabled={!paginacao.temAnterior} className={botaoDaPagina}>
            Previous
          </button>
          <span className="text-11 text-tertiary">{paginacao.rotulo}</span>
          <button onClick={() => setPagina((p) => p + 1)} disabled={!paginacao.temProxima} className={botaoDaPagina}>
            Next
          </button>
          <button
            onClick={() => {
              setAberto(false);
              setPagina(1);
            }}
            className="ml-2 text-11 text-accent-primary hover:underline"
          >
            Back to summary
          </button>
        </div>
      )}
    </div>
  );
}

function MilestonesByUser({ data, contexto }: { data: any; contexto?: TContextoDoRelatorio }) {
  const usuarios: any[] = data.usuarios ?? [];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Tickets" value={data.total ?? 0} />
        <KpiCard label="People" value={usuarios.length} />
      </KpiGrid>
      {!usuarios.length && <EmptyHint />}
      {usuarios.map((u) => (
        <ChamadosDoUsuario key={u.user_id} usuario={u} contexto={contexto} />
      ))}
    </div>
  );
}

// ── Weekly summary ──────────────────────────────────────────────────────────
function WeeklySummary({ data }: { data: any }) {
  const tipos: { key: string; label: string }[] = data.tipos ?? [];
  const contagem = (grupo: "concluidos" | "pendentes", rotulo: string): Column<any>[] => [
    ...tipos.map((t) => ({
      key: `${grupo}-${t.key}`,
      header: `${rotulo} ${t.label}`,
      align: "right" as const,
      render: (r: any) => r[grupo][t.key],
    })),
    {
      key: `${grupo}-total`,
      header: `${rotulo} total`,
      align: "right" as const,
      render: (r: any) => <strong>{r[grupo].total}</strong>,
    },
  ];
  const cols: Column<any>[] = [
    { key: "name", header: "System", render: (r) => <span className="font-medium text-primary">{r.name}</span> },
    { key: "interacoes", header: "Interactions", align: "right" },
    ...contagem("concluidos", "Done"),
    ...contagem("pendentes", "Pend."),
  ];
  const usuarios: any[] = data.usuarios ?? [];
  return (
    <div>
      <p className="text-12 text-secondary">
        Week of {fmtData(data.periodo?.inicio)} to {fmtData(data.periodo?.fim)}
      </p>
      {!usuarios.length && <EmptyHint />}
      {usuarios.map((u) => (
        <div key={u.user_id} className="print-avoid-break">
          <SectionTitle
            hint={`${u.totais.interacoes} interactions · ${u.totais.concluidos} completed · ${u.totais.pendentes} pending`}
          >
            {u.name}
          </SectionTitle>
          <ReportTable columns={cols} rows={u.sistemas} />
        </div>
      ))}
    </div>
  );
}

// ── Returned ─────────────────────────────────────────────────────────────────
function Returned({ data }: { data: any }) {
  const cols: Column<any>[] = [
    colunaChamado,
    colunaTitulo,
    { key: "project", header: "System" },
    { key: "entity", header: "Entity", render: (r) => r.entity ?? "—" },
    { key: "state", header: "Current stage" },
    { key: "total_devolucoes", header: "Returns", align: "right" },
    {
      key: "devolucoes",
      header: "Returned by",
      render: (r) => (
        <span className="flex flex-col leading-tight">
          {r.devolucoes.map((d: any) => (
            <span key={d.em}>
              {fmtDataHora(d.em)} · {d.por ?? "—"}
            </span>
          ))}
        </span>
      ),
    },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Returned tickets" value={data.kpis?.chamados ?? 0} accent="amber" />
        <KpiCard label="Returns" value={data.kpis?.devolucoes ?? 0} accent="red" />
      </KpiGrid>
      <SectionTitle>Tickets</SectionTitle>
      <ReportTable columns={cols} rows={data.rows ?? []} emptyLabel="No returns in the period." />
    </div>
  );
}

// ── Ticket log ────────────────────────────────────────────────────────────
function TicketLog({ data }: { data: any }) {
  const cols: Column<any>[] = [
    { key: "em", header: "Date and time", render: (r) => fmtDataHora(r.em) },
    { key: "chamado", header: "Ticket", render: (r) => <ChamadoRef row={r.chamado} /> },
    {
      key: "titulo",
      header: "Title",
      render: (r) => <span className="line-clamp-2">{r.chamado.name}</span>,
    },
    { key: "sistema", header: "System", render: (r) => r.chamado.project ?? "—" },
    { key: "usuario", header: "User", render: (r) => r.usuario.name },
    { key: "funcao", header: "Role", render: (r) => r.funcao?.nome ?? "—" },
    { key: "acao", header: "Action" },
    {
      key: "detalhe",
      header: "Detail",
      render: (r) => r.texto ?? ([r.de, r.para].some(Boolean) ? `${r.de ?? "—"} → ${r.para ?? "—"}` : "—"),
    },
  ];
  const rows: any[] = data.rows ?? [];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Records" value={data.total ?? 0} />
      </KpiGrid>
      {data.truncado && (
        <p className="mt-3 text-12 text-secondary">
          Showing the {rows.length} most recent. Use the filters to see the rest.
        </p>
      )}
      <SectionTitle>History</SectionTitle>
      <ReportTable columns={cols} rows={rows} />
    </div>
  );
}

const saldo = (valor: number) => <span className={valor > 0 ? "text-red-600" : "text-green-600"}>{valor}</span>;

// ── Balance ────────────────────────────────────────────────────────────────────
function Balance({ data }: { data: any }) {
  const t = data.totais ?? {};
  const cols: Column<any>[] = [
    { key: "periodo", header: data.granularidade === "ano" ? "Year" : "Month" },
    { key: "saldo_anterior", header: "Previous balance", align: "right" },
    { key: "abertos", header: "Opened", align: "right" },
    { key: "encerrados", header: "Closed", align: "right" },
    {
      key: "diferenca",
      header: "Closed minus opened",
      align: "right",
      render: (r) => <span className={r.diferenca < 0 ? "text-red-600 font-semibold" : ""}>{r.diferenca}</span>,
    },
    { key: "saldo_atual", header: "Current balance", align: "right", render: (r) => saldo(r.saldo_atual) },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Balance at start" value={t.saldo_inicial ?? 0} />
        <KpiCard label="Opened" value={t.abertos ?? 0} accent="blue" />
        <KpiCard label="Closed" value={t.encerrados ?? 0} accent="green" />
        <KpiCard label="Balance at end" value={t.saldo_final ?? 0} accent="amber" />
      </KpiGrid>
      <SectionTitle hint={`${fmtData(data.periodo?.inicio)} to ${fmtData(data.periodo?.fim)}`}>Balance</SectionTitle>
      <ReportTable columns={cols} rows={data.linhas ?? []} />
    </div>
  );
}

export const RENDERERS_DE_CHAMADOS: Record<string, TRendererDeRelatorio> = {
  "milestones-by-user": MilestonesByUser,
  "weekly-summary": WeeklySummary,
  returned: Returned,
  "ticket-log": TicketLog,
  balance: Balance,
};

// ── Sections that extend existing reports ─────────────────────────────────

const SITUACOES = [
  { key: "pendente", label: "Pending" },
  { key: "em_andamento", label: "In progress" },
  { key: "a_homologar", label: "To approve" },
  { key: "concluido", label: "Completed" },
];

const TIPOS = [
  { key: "correcao", label: "Fix" },
  { key: "melhoria", label: "Improvement" },
  { key: "projeto", label: "Project" },
  { key: "outros", label: "Other" },
];

const colunaSistema: Column<any> = {
  key: "name",
  header: "System",
  render: (r) => <span className="font-medium text-primary">{r.name}</span>,
};

/** "Tickets by system": service desk panel status and cross-tab with the type. */
export function SituacaoPorSistema({ rows }: { rows: any[] }) {
  const comSituacao = rows.filter((r) => r.situacoes);
  const situacaoCols: Column<any>[] = [
    colunaSistema,
    ...SITUACOES.map((s) => ({
      key: s.key,
      header: s.label,
      align: "right" as const,
      render: (r: any) => r.situacoes[s.key],
    })),
  ];
  const tipoCols: Column<any>[] = [
    colunaSistema,
    ...TIPOS.flatMap((t) => [
      {
        key: `${t.key}-total`,
        header: t.label,
        align: "right" as const,
        render: (r: any) => r.por_tipo[t.key].total,
      },
      {
        key: `${t.key}-aberto`,
        header: `${t.label} open`,
        align: "right" as const,
        render: (r: any) => r.por_tipo[t.key].total - r.por_tipo[t.key].concluido - r.por_tipo[t.key].cancelado,
      },
    ]),
  ];
  return (
    <>
      <SectionTitle>Status by system</SectionTitle>
      <ReportTable columns={situacaoCols} rows={comSituacao} />
      <SectionTitle>System by type</SectionTitle>
      <ReportTable columns={tipoCols} rows={comSituacao} />
    </>
  );
}

/** "Tickets by type": system × type matrix. */
export function MatrizSistemaPorTipo({ rows }: { rows: any[] }) {
  const cols: Column<any>[] = [
    colunaSistema,
    ...TIPOS.map((t) => ({ key: t.key, header: t.label, align: "right" as const })),
    { key: "total", header: "Total", align: "right" },
  ];
  return (
    <>
      <SectionTitle>System by type</SectionTitle>
      <ReportTable columns={cols} rows={rows} />
    </>
  );
}

/** "Time spent": each analyst's entries. */
export function LancamentosPorAnalista({ analistas }: { analistas: any[] }) {
  const cols: Column<any>[] = [
    {
      key: "logged_date",
      header: "Date",
      render: (r) => r.logged_date.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1"),
    },
    { key: "chamado", header: "Ticket", render: (r) => <ChamadoRef row={r.issue} /> },
    { key: "titulo", header: "Title", render: (r) => <span className="line-clamp-2">{r.issue.name}</span> },
    { key: "sistema", header: "System", render: (r) => r.issue.project ?? "—" },
    { key: "description", header: "Description", render: (r) => r.description || "—" },
    { key: "hours", header: "Hours", align: "right", render: (r) => fmtHours(r.hours) },
  ];
  return (
    <>
      {analistas.map((a) => (
        <div key={a.user_id} className="print-avoid-break">
          <SectionTitle hint={`${fmtHours(a.hours)} in ${a.entries.length} entry(ies)`}>{a.name}</SectionTitle>
          <ReportTable columns={cols} rows={a.entries} />
        </div>
      ))}
    </>
  );
}
