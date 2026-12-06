/**
 * Renderers of each report. `ReportRenderer` dispatches by reportId.
 * Each function receives the payload already loaded from the API (see ReportsService / backend).
 */
import {
  BarList,
  fmtDays,
  fmtHours,
  KpiCard,
  KpiGrid,
  PRIORITY_COLORS,
  CHART_PALETTE,
  ReportTable,
  SectionTitle,
  type BarItem,
  type Column,
} from "./ui";
import {
  LancamentosPorAnalista,
  MatrizSistemaPorTipo,
  RENDERERS_DE_CHAMADOS,
  SituacaoPorSistema,
  type TContextoDoRelatorio,
  type TRendererDeRelatorio,
} from "./renderers-chamados";

function ticketRef(row: { legacy_ticket_number?: string | null; sequence_id?: number | null }) {
  if (row.legacy_ticket_number) return row.legacy_ticket_number;
  if (row.sequence_id) return `#${row.sequence_id}`;
  return "—";
}

// ── 1. Tickets overview ──────────────────────────────────────────────
function TicketsOverview({ data }: { data: any }) {
  const k = data.kpis ?? {};
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Total tickets" value={k.total ?? 0} />
        <KpiCard label="Completed" value={k.completed ?? 0} accent="green" />
        <KpiCard label="In progress" value={k.in_progress ?? 0} accent="blue" />
        <KpiCard label="Pending" value={k.pending ?? 0} accent="amber" />
        <KpiCard label="Canceled" value={k.cancelled ?? 0} accent="red" />
        <KpiCard label="Completion rate" value={`${k.completion_rate ?? 0}%`} accent="green" />
        <KpiCard
          label="Average resolution time"
          value={fmtDays(k.avg_resolution_days)}
          hint="days between opening and completion"
        />
      </KpiGrid>

      <SectionTitle>Distribution by priority</SectionTitle>
      <BarList
        items={(data.by_priority ?? []).map(
          (p: any): BarItem => ({ label: p.label, value: p.count, color: PRIORITY_COLORS[p.key] })
        )}
      />

      <SectionTitle>Distribution by status</SectionTitle>
      <BarList
        items={(data.by_status ?? []).map(
          (s: any, i: number): BarItem => ({
            label: s.label,
            value: s.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
    </div>
  );
}

// ── 2. Tickets by system ─────────────────────────────────────────────────
function BySystem({ data }: { data: any }) {
  const cols: Column<any>[] = [
    { key: "name", header: "System", render: (r) => <span className="font-medium text-primary">{r.name}</span> },
    { key: "total", header: "Total", align: "right" },
    { key: "percentage", header: "% of total", align: "right", render: (r) => `${r.percentage}%` },
    { key: "completed", header: "Completed", align: "right" },
    { key: "open", header: "Open", align: "right" },
    { key: "avg", header: "Average time", align: "right", render: (r) => fmtDays(r.avg_resolution_days) },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Total tickets" value={data.total ?? 0} />
        <KpiCard label="Systems with tickets" value={data.count ?? 0} />
      </KpiGrid>
      <SectionTitle hint="Top 12">Systems ranking</SectionTitle>
      <BarList
        items={(data.rows ?? []).slice(0, 12).map(
          (r: any, i: number): BarItem => ({
            label: r.name,
            value: r.total,
            sub: `${r.percentage}%`,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>Breakdown by system</SectionTitle>
      <ReportTable columns={cols} rows={data.rows ?? []} />
      <SituacaoPorSistema rows={data.rows ?? []} />
    </div>
  );
}

// ── 3. Tickets by entity ────────────────────────────────────────────────
function ByEntity({ data }: { data: any }) {
  const cols: Column<any>[] = [
    { key: "name", header: "Entity", render: (r) => <span className="font-medium text-primary">{r.name}</span> },
    { key: "city", header: "City/State", render: (r) => [r.city, r.state].filter(Boolean).join(" / ") || "—" },
    { key: "total", header: "Total", align: "right" },
    { key: "percentage", header: "%", align: "right", render: (r) => `${r.percentage}%` },
    { key: "open", header: "Open", align: "right" },
    { key: "high_priority", header: "Urg./High", align: "right" },
    { key: "avg", header: "Average time", align: "right", render: (r) => fmtDays(r.avg_resolution_days) },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Total tickets" value={data.total ?? 0} />
        <KpiCard label="Entities with tickets" value={data.count ?? 0} />
      </KpiGrid>
      <SectionTitle hint="Top 12">Entities ranking</SectionTitle>
      <BarList
        items={(data.rows ?? []).slice(0, 12).map(
          (r: any, i: number): BarItem => ({
            label: r.name,
            value: r.total,
            sub: `${r.percentage}%`,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>Breakdown by entity</SectionTitle>
      <ReportTable columns={cols} rows={data.rows ?? []} />
    </div>
  );
}

// ── 4. Tickets by priority ──────────────────────────────────────────────
function ByPriority({ data }: { data: any }) {
  const cols: Column<any>[] = [
    { key: "label", header: "Priority", render: (r) => <span className="font-medium text-primary">{r.label}</span> },
    { key: "total", header: "Total", align: "right" },
    { key: "completed", header: "Completed", align: "right" },
    { key: "open", header: "Open", align: "right" },
    { key: "avg", header: "Average time", align: "right", render: (r) => fmtDays(r.avg_resolution_days) },
  ];
  const critCols: Column<any>[] = [
    { key: "ref", header: "Ticket", render: (r) => <span className="font-medium text-primary">{ticketRef(r)}</span> },
    { key: "name", header: "Title", render: (r) => <span className="line-clamp-1">{r.name}</span> },
    { key: "priority_label", header: "Priority" },
    { key: "project", header: "System", render: (r) => r.project ?? "—" },
    { key: "entity", header: "Entity", render: (r) => r.entity ?? "—" },
    { key: "age_days", header: "Age", align: "right", render: (r) => `${r.age_days} d` },
  ];
  return (
    <div>
      <SectionTitle>Distribution by priority</SectionTitle>
      <BarList
        items={(data.rows ?? []).map(
          (r: any): BarItem => ({ label: r.label, value: r.total, color: PRIORITY_COLORS[r.key] })
        )}
      />
      <SectionTitle>Performance by priority</SectionTitle>
      <ReportTable columns={cols} rows={data.rows ?? []} />
      <SectionTitle hint="Urgent/High open the longest">⚠ Critical list</SectionTitle>
      <ReportTable columns={critCols} rows={data.critical ?? []} emptyLabel="No critical open tickets. 🎉" />
    </div>
  );
}

// ── 5. Tickets by activity type ───────────────────────────────────────
function ByType({ data }: { data: any }) {
  const cols: Column<any>[] = [
    {
      key: "name",
      header: "Type / Label",
      render: (r) => (
        <span className="flex items-center gap-2 font-medium text-primary">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: r.color }} />
          {r.name}
        </span>
      ),
    },
    { key: "total", header: "Total", align: "right" },
    { key: "completed", header: "Completed", align: "right" },
    { key: "open", header: "Open", align: "right" },
    { key: "avg", header: "Average time", align: "right", render: (r) => fmtDays(r.avg_resolution_days) },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Tickets analyzed" value={data.total_issues ?? 0} />
        <KpiCard label="No label" value={data.untagged ?? 0} accent="amber" />
        <KpiCard label="Distinct types" value={(data.rows ?? []).length} />
      </KpiGrid>
      <SectionTitle>Volume by type</SectionTitle>
      <BarList
        items={(data.rows ?? [])
          .slice(0, 14)
          .map((r: any): BarItem => ({ label: r.name, value: r.total, color: r.color }))}
      />
      <SectionTitle>Breakdown</SectionTitle>
      <ReportTable columns={cols} rows={data.rows ?? []} />
      <MatrizSistemaPorTipo rows={data.by_system ?? []} />
    </div>
  );
}

// ── 6. Productivity by technician ────────────────────────────────────────────
function Productivity({ data }: { data: any }) {
  const cols: Column<any>[] = [
    { key: "name", header: "Assignee", render: (r) => <span className="font-medium text-primary">{r.name}</span> },
    { key: "assigned", header: "Assigned", align: "right" },
    { key: "completed", header: "Resolved", align: "right" },
    { key: "completion_rate", header: "Rate", align: "right", render: (r) => `${r.completion_rate}%` },
    { key: "avg", header: "Average time", align: "right", render: (r) => fmtDays(r.avg_resolution_days) },
    { key: "logged_hours", header: "Hours", align: "right", render: (r) => fmtHours(r.logged_hours) },
    { key: "interactions", header: "Interactions", align: "right" },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="People with activity" value={data.count ?? 0} />
      </KpiGrid>
      <SectionTitle hint="Top 12 by assigned tickets">Workload by assignee</SectionTitle>
      <BarList
        items={(data.rows ?? []).slice(0, 12).map(
          (r: any, i: number): BarItem => ({
            label: r.name,
            value: r.assigned,
            sub: `${r.completed} resolved`,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>Breakdown by assignee</SectionTitle>
      <ReportTable columns={cols} rows={data.rows ?? []} />
    </div>
  );
}

// ── 7. Time spent ──────────────────────────────────────────────────────────
function TimeTracking({ data }: { data: any }) {
  const k = data.kpis ?? {};
  const issueCols: Column<any>[] = [
    { key: "ref", header: "Ticket", render: (r) => <span className="font-medium text-primary">{ticketRef(r)}</span> },
    { key: "name", header: "Title", render: (r) => <span className="line-clamp-1">{r.name}</span> },
    { key: "project", header: "System", render: (r) => r.project ?? "—" },
    { key: "hours", header: "Hours", align: "right", render: (r) => fmtHours(r.hours) },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Total logged" value={fmtHours(k.total_hours)} />
        <KpiCard label="Entries" value={k.entries ?? 0} />
        <KpiCard label="Average per entry" value={`${k.avg_minutes_per_entry ?? 0} min`} />
      </KpiGrid>
      <SectionTitle>Hours by user</SectionTitle>
      <BarList
        unit="h"
        items={(data.by_user ?? []).slice(0, 12).map(
          (u: any, i: number): BarItem => ({
            label: u.name,
            value: u.hours,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>Hours by system</SectionTitle>
      <BarList
        unit="h"
        items={(data.by_system ?? []).slice(0, 12).map(
          (s: any, i: number): BarItem => ({
            label: s.name,
            value: s.hours,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>Tickets that consumed the most time</SectionTitle>
      <ReportTable columns={issueCols} rows={data.top_issues ?? []} />
      <LancamentosPorAnalista analistas={data.by_analyst ?? []} />
    </div>
  );
}

// ── 8. Interactions / messages ───────────────────────────────────────────────
function Interactions({ data }: { data: any }) {
  const k = data.kpis ?? {};
  const issueCols: Column<any>[] = [
    { key: "ref", header: "Ticket", render: (r) => <span className="font-medium text-primary">{ticketRef(r)}</span> },
    { key: "name", header: "Title", render: (r) => <span className="line-clamp-1">{r.name}</span> },
    { key: "project", header: "System", render: (r) => r.project ?? "—" },
    { key: "entity", header: "Entity", render: (r) => r.entity ?? "—" },
    { key: "interactions", header: "Interactions", align: "right" },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Total interactions" value={k.total_interactions ?? 0} />
        <KpiCard label="Tickets" value={k.total_issues ?? 0} />
        <KpiCard label="Average per ticket" value={k.avg_per_issue ?? 0} />
      </KpiGrid>
      <SectionTitle hint="Possible bottlenecks">Tickets with the most interactions</SectionTitle>
      <ReportTable columns={issueCols} rows={data.most_active_issues ?? []} />
      <SectionTitle>Interactions by user</SectionTitle>
      <BarList
        items={(data.by_user ?? []).slice(0, 12).map(
          (u: any, i: number): BarItem => ({
            label: u.name,
            value: u.interactions,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>Interactions by system</SectionTitle>
      <BarList
        items={(data.by_system ?? []).slice(0, 12).map(
          (s: any, i: number): BarItem => ({
            label: s.name,
            value: s.interactions,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
    </div>
  );
}

// ── 9. Visits overview ───────────────────────────────────────────────
function VisitsOverview({ data }: { data: any }) {
  const k = data.kpis ?? {};
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Total visits" value={k.total ?? 0} />
        <KpiCard label="Completed" value={k.completed ?? 0} accent="green" />
        <KpiCard label="Scheduled" value={k.scheduled ?? 0} accent="blue" />
        <KpiCard label="Canceled" value={k.cancelled ?? 0} accent="red" />
        <KpiCard label="Average duration" value={fmtHours(k.avg_duration_hours)} />
      </KpiGrid>
      <SectionTitle>By status</SectionTitle>
      <BarList
        items={(data.by_status ?? []).map(
          (s: any, i: number): BarItem => ({
            label: s.label,
            value: s.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>By reason</SectionTitle>
      <BarList
        items={(data.by_motive ?? []).map(
          (m: any, i: number): BarItem => ({
            label: m.label,
            value: m.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>By technician</SectionTitle>
      <BarList
        items={(data.by_technician ?? []).slice(0, 12).map(
          (t: any, i: number): BarItem => ({
            label: t.name,
            value: t.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>By entity</SectionTitle>
      <BarList
        items={(data.by_entity ?? []).slice(0, 12).map(
          (e: any, i: number): BarItem => ({
            label: e.name,
            value: e.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>By system</SectionTitle>
      <BarList
        items={(data.by_system ?? []).map(
          (s: any, i: number): BarItem => ({
            label: s.name,
            value: s.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>By city</SectionTitle>
      <BarList
        items={(data.by_city ?? []).slice(0, 12).map(
          (c: any, i: number): BarItem => ({
            label: c.name,
            value: c.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
    </div>
  );
}

// ── 10. Time trend ──────────────────────────────────────────────────
function Trends({ data }: { data: any }) {
  const series: any[] = data.series ?? [];
  const cols: Column<any>[] = [
    { key: "month", header: "Month", render: (r) => <span className="font-medium text-primary">{r.month}</span> },
    { key: "created", header: "Created", align: "right" },
    { key: "completed", header: "Completed", align: "right" },
    {
      key: "net",
      header: "Balance (backlog)",
      align: "right",
      render: (r) => (
        <span className={r.net > 0 ? "text-red-600" : "text-green-600"}>{r.net > 0 ? `+${r.net}` : r.net}</span>
      ),
    },
  ];
  return (
    <div>
      <SectionTitle hint="Filtered period or last 12 months">Created vs completed</SectionTitle>
      <div className="space-y-2">
        {series.map((s) => {
          const max = Math.max(1, ...series.map((x) => Math.max(x.created, x.completed)));
          return (
            <div key={s.month} className="flex items-center gap-3">
              <div className="w-20 shrink-0 text-12 text-secondary">{s.month}</div>
              <div className="flex-1 space-y-1">
                <div className="relative h-3 overflow-hidden rounded bg-surface-2">
                  <div className="bg-blue-500 h-full rounded" style={{ width: `${(s.created / max) * 100}%` }} />
                </div>
                <div className="relative h-3 overflow-hidden rounded bg-surface-2">
                  <div className="bg-green-500 h-full rounded" style={{ width: `${(s.completed / max) * 100}%` }} />
                </div>
              </div>
              <div className="w-24 shrink-0 text-right text-11 tabular-nums">
                <span className="text-blue-600">{s.created}</span> /{" "}
                <span className="text-green-600">{s.completed}</span>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-11 text-tertiary">
        <span className="text-blue-600">■</span> Created &nbsp; <span className="text-green-600">■</span> Completed
      </p>
      <SectionTitle>Monthly table</SectionTitle>
      <ReportTable columns={cols} rows={series} />
    </div>
  );
}

// ── 11. Backlog aging ───────────────────────────────────────────────────────
function BacklogAging({ data }: { data: any }) {
  const bucketColors = ["#22c55e", "#eab308", "#f97316", "#ef4444"];
  const oldCols: Column<any>[] = [
    { key: "ref", header: "Ticket", render: (r) => <span className="font-medium text-primary">{ticketRef(r)}</span> },
    { key: "name", header: "Title", render: (r) => <span className="line-clamp-1">{r.name}</span> },
    { key: "priority_label", header: "Priority" },
    { key: "project", header: "System", render: (r) => r.project ?? "—" },
    { key: "entity", header: "Entity", render: (r) => r.entity ?? "—" },
    { key: "age_days", header: "Age", align: "right", render: (r) => `${r.age_days} d` },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Open tickets" value={data.total_open ?? 0} accent="amber" />
      </KpiGrid>
      <SectionTitle>Distribution by age</SectionTitle>
      <BarList
        items={(data.buckets ?? []).map(
          (b: any, i: number): BarItem => ({
            label: b.range,
            value: b.count,
            color: bucketColors[i % bucketColors.length],
          })
        )}
      />
      <SectionTitle hint="Top 25 oldest">Aging tickets</SectionTitle>
      <ReportTable columns={oldCols} rows={data.oldest ?? []} emptyLabel="No open tickets." />
    </div>
  );
}

// ── 12. SLA ─────────────────────────────────────────────────────────────────
function Sla({ data }: { data: any }) {
  const k = data.kpis ?? {};
  const cols: Column<any>[] = [
    { key: "label", header: "Priority", render: (r) => <span className="font-medium text-primary">{r.label}</span> },
    { key: "resolved", header: "Resolved", align: "right" },
    { key: "avg", header: "Average time", align: "right", render: (r) => fmtHours(r.avg_resolution_hours) },
  ];
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Resolved tickets" value={k.total_resolved ?? 0} />
        <KpiCard label="Average time" value={fmtHours(k.avg_resolution_hours)} />
        <KpiCard label="Resolved in ≤ 24h" value={`${k.pct_within_24h ?? 0}%`} accent="green" />
        <KpiCard label="Resolved in ≤ 72h" value={`${k.pct_within_72h ?? 0}%`} accent="green" />
      </KpiGrid>
      <SectionTitle>Distribution of resolution times</SectionTitle>
      <BarList
        items={(data.bands ?? []).map(
          (b: any, i: number): BarItem => ({
            label: b.range,
            value: b.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle>Average time by priority</SectionTitle>
      <ReportTable columns={cols} rows={data.by_priority ?? []} />
    </div>
  );
}

// ── 13. Executive dashboard ─────────────────────────────────────────────────
function Executive({ data }: { data: any }) {
  const k = data.kpis ?? {};
  return (
    <div>
      <KpiGrid>
        <KpiCard label="Total tickets" value={k.total_tickets ?? 0} />
        <KpiCard label="Completed" value={k.completed ?? 0} accent="green" />
        <KpiCard label="Completion rate" value={`${k.completion_rate ?? 0}%`} accent="green" />
        <KpiCard label="Open" value={k.open_total ?? 0} accent="amber" />
        <KpiCard
          label="Urgent/High open"
          value={k.open_high_priority ?? 0}
          accent="red"
          hint="management attention"
        />
        <KpiCard label="Average resolution time" value={fmtDays(k.avg_resolution_days)} />
        <KpiCard label="Hours logged" value={fmtHours(k.total_logged_hours)} />
        <KpiCard label="Technical visits" value={k.total_visits ?? 0} accent="blue" />
      </KpiGrid>
      <SectionTitle hint="Top 5">Systems with the most tickets</SectionTitle>
      <BarList
        items={(data.top_systems ?? []).map(
          (s: any, i: number): BarItem => ({
            label: s.name,
            value: s.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
      <SectionTitle hint="Top 5">Entities with the most tickets</SectionTitle>
      <BarList
        items={(data.top_entities ?? []).map(
          (e: any, i: number): BarItem => ({
            label: e.name,
            value: e.count,
            color: CHART_PALETTE[i % CHART_PALETTE.length],
          })
        )}
      />
    </div>
  );
}

const RENDERERS: Record<string, TRendererDeRelatorio> = {
  "tickets-overview": TicketsOverview,
  "by-system": BySystem,
  "by-entity": ByEntity,
  "by-priority": ByPriority,
  "by-type": ByType,
  productivity: Productivity,
  "time-tracking": TimeTracking,
  interactions: Interactions,
  "visits-overview": VisitsOverview,
  trends: Trends,
  "backlog-aging": BacklogAging,
  sla: Sla,
  executive: Executive,
  ...RENDERERS_DE_CHAMADOS,
};

export function ReportRenderer({
  reportId,
  data,
  contexto,
}: {
  reportId: string;
  data: any;
  contexto?: TContextoDoRelatorio;
}) {
  const Comp = RENDERERS[reportId];
  if (!Comp) return <p className="text-12 text-tertiary">Unknown report.</p>;
  return <Comp data={data} contexto={contexto} />;
}
