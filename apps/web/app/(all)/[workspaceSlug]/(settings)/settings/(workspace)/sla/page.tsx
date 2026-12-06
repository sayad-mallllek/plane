import { useCallback, useEffect, useState } from "react";
import { observer } from "mobx-react";
import { Clock, Tag } from "lucide-react";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";

type PrioritySla = { urgent: number; high: number; medium: number; low: number; none: number };
type LabelSla = { name: string; color: string; sla_hours: number | null; project_count: number };

const PRIORITY_LABELS: Record<keyof PrioritySla, string> = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "No priority",
};

const DEFAULTS: PrioritySla = { urgent: -8, high: -4, medium: 0, low: 8, none: 0 };

// Human hint: 96 -> "4 days", 16 -> "16h"
const hoursHint = (h: number | null) => {
  if (h === null || isNaN(h)) return "no due date";
  if (h % 24 === 0 && h >= 24) return `${h / 24} day(s)`;
  return `${h}h`;
};

const WorkspaceSlaPage = observer(() => {
  const { currentWorkspace } = useWorkspace();
  const slug = currentWorkspace?.slug ?? "";
  const { can, isLoading: isLoadingActions } = useMyWorkspaceActions(slug || undefined);
  // The PUT /label-sla/ checks `label.sla`.
  const canManage = can("label.sla");

  const [sla, setSla] = useState<PrioritySla>(DEFAULTS);
  const [labels, setLabels] = useState<LabelSla[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingPriority, setSavingPriority] = useState(false);
  const [savingLabels, setSavingLabels] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [slaRes, labelRes] = await Promise.all([
        fetch(`/api/instances/priority-sla/`, { credentials: "include" }).then((r) => r.json()).catch(() => null),
        slug
          ? fetch(`/api/workspaces/${slug}/label-sla/`, { credentials: "include" }).then((r) => r.json()).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (slaRes?.priority_sla) setSla({ ...DEFAULTS, ...slaRes.priority_sla });
      if (labelRes?.labels) setLabels(labelRes.labels);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    load();
  }, [load]);

  if (isLoadingActions) return null;
  if (!canManage) return <NotAuthorizedView section="settings" className="h-auto" />;

  const savePriority = async () => {
    setSavingPriority(true);
    try {
      const res = await fetch(`/api/instances/priority-sla/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ priority_sla: sla }),
      });
      if (!res.ok) throw new Error();
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Saved", message: "Priority adjustments updated." });
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Failed to save (requires instance admin)." });
    } finally {
      setSavingPriority(false);
    }
  };

  const saveLabels = async () => {
    setSavingLabels(true);
    try {
      const res = await fetch(`/api/workspaces/${slug}/label-sla/`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          labels: labels.map((l) => ({ name: l.name, color: l.color, sla_hours: l.sla_hours })),
        }),
      });
      if (!res.ok) throw new Error();
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Saved", message: "Label due dates updated." });
      await load();
    } catch {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Failed to save label due dates." });
    } finally {
      setSavingLabels(false);
    }
  };

  const setLabelHours = (name: string, value: string) =>
    setLabels((prev) =>
      prev.map((l) => (l.name === name ? { ...l, sla_hours: value === "" ? null : Number(value) } : l))
    );

  return (
    <SettingsContentWrapper>
      <PageHead title="SLA / Due dates" />
      <div className="flex flex-col gap-8">
        <div className="border-b border-subtle pb-3">
          <h3 className="flex items-center gap-2 text-lg font-medium text-primary">
            <Clock className="h-5 w-5" /> SLA / Due dates
          </h3>
          <p className="text-xs text-secondary-text">
            The automatic due date is set by the <b>label</b> applied to the item and adjusted by the{" "}
            <b>priority</b>. Hours are elapsed (calendar) hours. When a label with a due date is applied, the due date is
            filled in automatically if there is not one yet.
          </p>
        </div>

        {loading ? (
          <div className="py-8 text-center text-sm text-secondary-text">Loading...</div>
        ) : (
          <>
            {/* ── Labels (base due date) ─────────────────────────────────────── */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="flex items-center gap-2 text-sm font-medium text-primary">
                  <Tag className="h-4 w-4" /> Due date per label (workspace level)
                </h4>
                <Button variant="primary" size="sm" loading={savingLabels} onClick={saveLabels}>
                  Save labels
                </Button>
              </div>
              <p className="mb-3 text-[11px] text-secondary-text">
                Enter the due date in hours for each label. Empty = no automatic due date. Applies to all projects.
              </p>
              {labels.length === 0 ? (
                <p className="text-xs text-secondary-text">No labels found.</p>
              ) : (
                <div className="max-w-xl space-y-2">
                  {labels.map((l) => (
                    <div key={l.name} className="flex items-center justify-between gap-3 rounded border border-subtle px-3 py-2">
                      <span className="flex items-center gap-2 text-sm text-primary">
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: l.color || "#94a3b8" }} />
                        {l.name}
                        <span className="text-[10px] text-secondary-text">({l.project_count} projeto(s))</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={l.sla_hours ?? ""}
                          placeholder="—"
                          onChange={(e) => setLabelHours(l.name, e.target.value)}
                          className="w-24 rounded border border-subtle bg-surface-2 px-3 py-1.5 text-sm text-primary outline-none focus:border-accent-strong"
                        />
                        <span className="w-20 text-xs text-secondary-text">{hoursHint(l.sla_hours)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* ── Adjustment per priority ──────────────────────────────────────── */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-sm font-medium text-primary">Adjustment per priority</h4>
                <Button variant="primary" size="sm" loading={savingPriority} onClick={savePriority}>
                  Save priorities
                </Button>
              </div>
              <p className="mb-3 text-[11px] text-secondary-text">
                Adds/subtracts hours to the due date of the label (negative shortens, positive extends).
              </p>
              <div className="max-w-md space-y-3">
                {(Object.keys(PRIORITY_LABELS) as (keyof PrioritySla)[]).map((p) => (
                  <div key={p} className="flex items-center justify-between gap-4">
                    <label className="text-sm text-primary">{PRIORITY_LABELS[p]}</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={sla[p]}
                        onChange={(e) => setSla((prev) => ({ ...prev, [p]: Number(e.target.value) }))}
                        className="w-24 rounded border border-subtle bg-surface-2 px-3 py-1.5 text-sm text-primary outline-none focus:border-accent-strong"
                      />
                      <span className="text-xs text-secondary-text">hours</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </SettingsContentWrapper>
  );
});

export default WorkspaceSlaPage;
