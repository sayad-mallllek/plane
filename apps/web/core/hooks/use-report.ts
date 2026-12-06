/**
 * Data for a management report (`/workspaces/:slug/reports/:reportId/`).
 * Keeps the previous result while a new filter loads, so the screen does not
 * flicker on every change.
 */
import useSWR from "swr";
import reportsService, { type ReportFilters } from "@/services/reports.service";

type TUseReportOptions = {
  /** Polling interval in ms (TV panel); 0 turns it off. */
  refreshInterval?: number;
};

export function useReport<T = any>(
  workspaceSlug: string | undefined,
  reportId: string | undefined,
  params: ReportFilters,
  options: TUseReportOptions = {}
) {
  const key = workspaceSlug && reportId ? ["REPORT", workspaceSlug, reportId, JSON.stringify(params)] : null;
  const { data, error, isLoading, isValidating, mutate } = useSWR<T>(
    key,
    () => reportsService.load<T>(workspaceSlug!, reportId!, params),
    { revalidateOnFocus: false, keepPreviousData: true, refreshInterval: options.refreshInterval ?? 0 }
  );

  return { data, error, isLoading, isFetching: isValidating, refetch: mutate };
}

/**
 * A person's tickets in the per-user analytics, paginated. Only fetches when
 * `ativo` is set: the report row loads the list when the user expands it.
 */
export function useChamadosDoUsuario<T = any>(
  workspaceSlug: string | undefined,
  userId: string | undefined,
  params: ReportFilters,
  pagina: number,
  ativo: boolean
) {
  const key =
    ativo && workspaceSlug && userId
      ? ["REPORT_CHAMADOS_DO_USUARIO", workspaceSlug, userId, JSON.stringify(params), pagina]
      : null;
  const { data, error, isLoading, isValidating, mutate } = useSWR<T>(
    key,
    () => reportsService.chamadosDoUsuario<T>(workspaceSlug!, userId!, { ...params, page: pagina }),
    { revalidateOnFocus: false, keepPreviousData: true }
  );

  return { data, error, isLoading, isFetching: isValidating, refetch: mutate };
}
