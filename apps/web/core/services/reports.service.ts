import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

// ─────────────────────────────────────────────────────────────────────────────
// Management reports service — 1 method per endpoint of the backend's
// `reports` module (apps/api-ts/src/modules/reports). All accept optional filters
// for period (date_from/date_to), project (project_ids) and entity (entity_id).
// ─────────────────────────────────────────────────────────────────────────────

export type ReportFilters = {
  project_ids?: string;
  entity_id?: string;
  date_from?: string;
  date_to?: string;
  user_id?: string;
  uf?: string;
  city?: string;
  perfil?: string;
  situacao?: string;
  granularidade?: string;
  etapa?: string;
  funcao?: string;
  setor?: string;
  /** Sample per person in the per-user breakdown. */
  por_usuario?: number;
  page?: number;
  per_page?: number;
};

export class ReportsService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  private fetch<T>(workspaceSlug: string, report: string, params?: ReportFilters): Promise<T | null> {
    return this.get(`/api/workspaces/${workspaceSlug}/reports/${report}/`, { params })
      .then((res) => res?.data as T)
      .catch(() => null);
  }

  ticketsOverview(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "tickets-overview", params);
  }
  bySystem(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "by-system", params);
  }
  byEntity(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "by-entity", params);
  }
  byPriority(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "by-priority", params);
  }
  byType(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "by-type", params);
  }
  productivity(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "productivity", params);
  }
  timeTracking(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "time-tracking", params);
  }
  interactions(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "interactions", params);
  }
  visitsOverview(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "visits-overview", params);
  }
  trends(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "trends", params);
  }
  backlogAging(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "backlog-aging", params);
  }
  sla(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "sla", params);
  }
  executive(slug: string, params?: ReportFilters) {
    return this.fetch<any>(slug, "executive", params);
  }

  byReportId(slug: string, reportId: string, params?: ReportFilters) {
    return this.fetch<any>(slug, reportId, params);
  }

  /**
   * A person's tickets in the per-user breakdown, paginated. The report
   * listing brings only a sample per person; the rest comes from here.
   */
  chamadosDoUsuario<T = any>(slug: string, userId: string, params?: ReportFilters): Promise<T> {
    return this.get(`/api/workspaces/${slug}/reports/milestones-by-user/${userId}/`, { params })
      .then((res) => res?.data as T)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }

  /** Same as `byReportId`, but lets the error bubble up: the screen shows the reason (no permission, invalid filter). */
  load<T = any>(slug: string, reportId: string, params?: ReportFilters): Promise<T> {
    return this.get(`/api/workspaces/${slug}/reports/${reportId}/`, { params })
      .then((res) => res?.data as T)
      .catch((error) => {
        throw error?.response?.data ?? error;
      });
  }
}

const reportsService = new ReportsService();
export default reportsService;
