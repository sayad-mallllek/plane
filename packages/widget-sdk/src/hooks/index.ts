import { useState, useEffect, useCallback } from "react";
import { workerItemsApi } from "../api/worker-items";
import { intakesApi } from "../api/intakes";
import { actionsApi } from "../api/actions";
import { statsApi } from "../api/stats";
import { usersApi } from "../api/users";
import { entitiesApi } from "../api/entities";
import type {
  WorkerItem,
  WorkerItemFilters,
  Intake,
  IntakeFilters,
  Action,
  ActionFilters,
  StatsOverview,
  User,
  UserFilters,
  Entity,
  EntityFilters,
  PaginatedResponse,
  WidgetQueryResult,
} from "../types";

type AsyncState<T> = Omit<WidgetQueryResult<T>, "refetch">;

function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): WidgetQueryResult<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: null, loading: true, error: null });

  const run = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    fn()
      .then((data) => setState({ data, loading: false, error: null }))
      .catch((e: any) => setState({ data: null, loading: false, error: e?.message ?? "Error" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    run();
  }, [run]);

  return { ...state, refetch: run };
}

// ── WorkerItems ───────────────────────────────────────────────────────────────

/**
 * Lists tickets and re-runs the query when the filters change.
 * @permission worker-items.read
 * @param filters Filters and pagination of `workerItemsApi.find`.
 * @returns `{ data, loading, error, refetch }` with a page of tickets.
 * @example
 * const { data, loading } = useWorkerItems({ status: "started", limit: 5 });
 * if (loading) return <p>Loading...</p>;
 * return <ul>{data?.data.map((c) => <li key={c.id}>{c.name}</li>)}</ul>;
 */
export function useWorkerItems(filters?: WorkerItemFilters): WidgetQueryResult<PaginatedResponse<WorkerItem>> {
  return useAsync(() => workerItemsApi.find(filters), [JSON.stringify(filters)]);
}

/**
 * Reads a ticket by id.
 * @permission worker-items.read
 * @param id Ticket id.
 * @returns `{ data, loading, error, refetch }` with the ticket.
 * @example
 * const { data: chamado } = useWorkerItem(id);
 */
export function useWorkerItem(id: string): WidgetQueryResult<WorkerItem> {
  return useAsync(() => workerItemsApi.findById(id), [id]);
}

// ── Intakes ───────────────────────────────────────────────────────────────────

/**
 * Lists triage requests.
 * @permission intakes.read
 * @param filters Filters and pagination of `intakesApi.find`.
 * @returns `{ data, loading, error, refetch }` with a page of requests.
 * @example
 * const { data } = useIntakes({ limit: 10 });
 */
export function useIntakes(filters?: IntakeFilters): WidgetQueryResult<PaginatedResponse<Intake>> {
  return useAsync(() => intakesApi.find(filters), [JSON.stringify(filters)]);
}

/**
 * Reads a request by id.
 * @permission intakes.read
 * @param id Request id.
 * @returns `{ data, loading, error, refetch }` with the request.
 * @example
 * const { data: solicitacao } = useIntake(id);
 */
export function useIntake(id: string): WidgetQueryResult<Intake> {
  return useAsync(() => intakesApi.findById(id), [id]);
}

// ── Actions ───────────────────────────────────────────────────────────────────

/**
 * Lists actions (tickets in the summarized view).
 * @permission actions.read
 * @param filters Filters and pagination of `actionsApi.find`.
 * @returns `{ data, loading, error, refetch }` with a page of actions.
 * @example
 * const { data } = useActions({ entity_id: entidadeId });
 */
export function useActions(filters?: ActionFilters): WidgetQueryResult<PaginatedResponse<Action>> {
  return useAsync(() => actionsApi.find(filters), [JSON.stringify(filters)]);
}

/**
 * Reads an action by id.
 * @permission actions.read
 * @param id Ticket id.
 * @returns `{ data, loading, error, refetch }` with the action.
 * @example
 * const { data: acao } = useAction(id);
 */
export function useAction(id: string): WidgetQueryResult<Action> {
  return useAsync(() => actionsApi.findById(id), [id]);
}

// ── Stats ─────────────────────────────────────────────────────────────────────

/**
 * Space overview: open and closed tickets, requests and actions.
 * @permission stats.read
 * @param filters Query space. Without it, the open space applies.
 * @returns `{ data, loading, error, refetch }` with the totals.
 * @example
 * const { data } = useStats();
 * return <strong>{data?.worker_items_open ?? 0} open</strong>;
 */
export function useStats(filters?: { workspace_slug?: string }): WidgetQueryResult<StatsOverview> {
  return useAsync(() => statsApi.overview(filters), [JSON.stringify(filters)]);
}

// ── Entities ──────────────────────────────────────────────────────────────────

/**
 * Lists entities (clients).
 * @permission entities.read
 * @param filters Search, pagination and inclusion of inactive ones.
 * @returns `{ data, loading, error, refetch }` with a page of entities.
 * @example
 * const { data } = useEntities({ search: busca });
 */
export function useEntities(filters?: EntityFilters): WidgetQueryResult<PaginatedResponse<Entity>> {
  return useAsync(() => entitiesApi.find(filters), [JSON.stringify(filters)]);
}

/**
 * Reads an entity by id.
 * @permission entities.read
 * @param id Entity id.
 * @returns `{ data, loading, error, refetch }` with the entity.
 * @example
 * const { data: entidade } = useEntity(id);
 */
export function useEntity(id: string): WidgetQueryResult<Entity> {
  return useAsync(() => entitiesApi.findById(id), [id]);
}

// ── Users ─────────────────────────────────────────────────────────────────────

/**
 * Lists the members of the space.
 * @permission users.read
 * @param filters Search and pagination.
 * @returns `{ data, loading, error, refetch }` with a page of people.
 * @example
 * const { data } = useUsers({ search: "ana" });
 */
export function useUsers(filters?: UserFilters): WidgetQueryResult<PaginatedResponse<User>> {
  return useAsync(() => usersApi.find(filters), [JSON.stringify(filters)]);
}

/**
 * Reads the signed-in person.
 * @permission users.read
 * @returns `{ data, loading, error, refetch }` with the person.
 * @example
 * const { data: eu } = useCurrentUser();
 * return <p>Hello, {eu?.display_name}</p>;
 */
export function useCurrentUser(): WidgetQueryResult<User> {
  return useAsync(() => usersApi.current(), []);
}
