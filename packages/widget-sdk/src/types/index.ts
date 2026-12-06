import type { WidgetPermission } from "../contrato";

/** A page of a gateway listing. Numbering starts at 0. */
export interface PaginatedResponse<T> {
  /** Items on the page. */
  data: T[];
  /** Number of the returned page, starting at 0. */
  page: number;
  /** Total items across all pages. */
  total: number;
  /** Number of pages with the `limit` used. */
  total_pages: number;
}

/** Stage (state) of a ticket. */
export interface WorkerItemState {
  /** Stage id. */
  id: string;
  /** Displayed stage name, for example "Em atendimento". */
  name: string;
  /** Stage group: backlog, unstarted, started, completed or cancelled. */
  group: string;
}

/** Ticket, as the gateway returns it. */
export interface WorkerItem {
  /** Ticket id. */
  id: string;
  /** Sequential number of the ticket within the system (the 42 in SUP-42). */
  sequence_id: number;
  /** Ticket title. */
  name: string;
  /** Description in HTML, when the gateway includes it. */
  description_html?: string | null;
  /** Ticket priority. */
  priority: "urgent" | "high" | "medium" | "low" | "none";
  /** Current stage, or null when there is no stage. */
  state: WorkerItemState | null;
  /** Ticket assignees. */
  assignees: Array<{ id: string; display_name: string; email?: string }>;
  /** Ticket labels. */
  labels: Array<{ id: string; name: string; color: string }>;
  /** Entity (client) of the ticket, or null. */
  entity_id: string | null;
  /** System (project) of the ticket. */
  project_id: string;
  /** Space of the ticket. */
  workspace_id: string;
  /** Creation, in ISO 8601. */
  created_at: string;
  /** Last change, in ISO 8601. */
  updated_at: string;
  /** Completion, in ISO 8601, or null if it is open. */
  completed_at: string | null;
}

/** Filters of the ticket listing. All optional. */
export interface WorkerItemFilters {
  /** Query space. Without it, the space the widget is open in applies. */
  workspace_slug?: string;
  /** Only tickets of this entity (client). */
  entity_id?: string;
  /** Only tickets with a stage in this group: backlog, unstarted, started, completed or cancelled. */
  status?: string;
  /** Only tickets of this assignee. */
  assignee_id?: string;
  /** Search in the ticket title and number. */
  search?: string;
  /** Page, starting at 0. Default: 0. */
  page?: number;
  /** Items per page. Default: 20; maximum: 100. */
  limit?: number;
}

/** Ticket totals. */
export interface WorkerItemStats {
  /** All visible tickets. */
  total: number;
  /** Open tickets. */
  open: number;
  /** Completed or cancelled tickets. */
  closed: number;
  /** Count by priority (urgent, high, medium, low, none). */
  by_priority: Record<string, number>;
}

/** Triage request (intake). */
export interface Intake {
  /** Request id. */
  id: string;
  /** Request title. */
  name: string;
  /** Description as text, or null. */
  description: string | null;
  /** System (project) of the triage. */
  project_id: string;
  /** Space of the request. */
  workspace_id: string;
  /** Creation, in ISO 8601. */
  created_at: string;
  /** Last change, in ISO 8601. */
  updated_at: string;
}

/** Filters of the request listing. All optional. */
export interface IntakeFilters {
  /** Query space. Without it, the space the widget is open in applies. */
  workspace_slug?: string;
  /** Only requests of this system (project). */
  project_id?: string;
  /** Reserved: the gateway does not filter by status yet. */
  status?: number;
  /** Page, starting at 0. Default: 0. */
  page?: number;
  /** Items per page. Default: 20; maximum: 100. */
  limit?: number;
}

/** Request totals. */
export interface IntakeStats {
  /** All visible requests. */
  total: number;
}

/** Ticket in the summarized actions view. */
export interface Action {
  /** Ticket id. */
  id: string;
  /** Ticket title. */
  name: string;
  /** Ticket priority. */
  priority: string;
  /** Current stage, or null. */
  state: WorkerItemState | null;
  /** Entity (client) of the ticket, or null. */
  entity_id: string | null;
  /** Creation, in ISO 8601. */
  created_at: string;
  /** Last change, in ISO 8601. */
  updated_at: string;
}

/** Filters of the action listing. All optional. */
export interface ActionFilters {
  /** Query space. Without it, the space the widget is open in applies. */
  workspace_slug?: string;
  /** Only actions of this entity (client). */
  entity_id?: string;
  /** Only actions of this assignee. */
  assignee_id?: string;
  /** Page, starting at 0. Default: 0. */
  page?: number;
  /** Items per page. Default: 20; maximum: 100. */
  limit?: number;
}

/** Action totals. */
export interface ActionStats {
  /** All visible actions. */
  total: number;
  /** Open actions. */
  open: number;
  /** Completed or cancelled actions. */
  closed: number;
}

/** Space overview. */
export interface StatsOverview {
  /** All visible tickets. */
  worker_items_total: number;
  /** Open tickets. */
  worker_items_open: number;
  /** Completed or cancelled tickets. */
  worker_items_closed: number;
  /** Triage requests. */
  intakes_total: number;
  /** Actions (tickets in the summarized view). */
  actions_total: number;
}

/** Ticket totals of an entity. */
export interface EntityStats {
  /** Queried entity. */
  entity_id: string;
  /** All tickets of the entity. */
  total: number;
  /** Open tickets. */
  open: number;
  /** Completed or cancelled tickets. */
  closed: number;
}

/** Ticket activity in a period. */
export interface PeriodStats {
  /** Start of the period, as requested. */
  start_date: string;
  /** End of the period, as requested. */
  end_date: string;
  /** Tickets created in the period. */
  worker_items_created: number;
  /** Tickets completed in the period. */
  worker_items_completed: number;
}

/** Person (member of the space or the signed-in person). */
export interface User {
  /** Person id. */
  id: string;
  /** Email. */
  email: string;
  /** Display name. */
  display_name: string;
  /** First name. */
  first_name?: string;
  /** Last name. */
  last_name?: string;
  /** Photo URL, or null. */
  avatar_url: string | null;
}

/** Filters of the people listing. All optional. */
export interface UserFilters {
  /** Search in the email and display name. */
  search?: string;
  /** Page, starting at 0. Default: 0. */
  page?: number;
  /** Items per page. Default: 20; maximum: 100. */
  limit?: number;
}

/** Entity (client served). */
export interface Entity {
  /** Entity id. */
  id: string;
  /** Entity name. */
  name: string;
  /** Entity type code, or null. */
  entity_type: number | null;
  /** City, or null. */
  city: string | null;
  /** State (UF), or null. */
  state: string | null;
  /** Space of the entity. */
  workspace_id: string;
  /** Creation, in ISO 8601. */
  created_at: string;
}

/** Filters of the entity listing. All optional. */
export interface EntityFilters {
  /** Query space. Without it, the space the widget is open in applies. */
  workspace_slug?: string;
  /** Search in the name. */
  search?: string;
  /** Includes inactive and frozen entities. Default: active ones only. */
  include_inactive?: boolean;
  /** Page, starting at 0. Default: 0. */
  page?: number;
  /** Items per page. Default: 20; maximum: 100. */
  limit?: number;
}

/** Parameters of `statsApi.period`. */
export interface PeriodFilters {
  /** Start of the period (YYYY-MM-DD). */
  start_date: string;
  /** End of the period (YYYY-MM-DD). */
  end_date: string;
  /** Query space. Without it, the space the widget is open in applies. */
  workspace_slug?: string;
}

/** Configuration of `uiApi.modal`. */
export interface ModalConfig {
  /** Modal title. */
  title: string;
  /** Content: text or React element. */
  content: React.ReactNode | string;
  /** Called when the modal closes. */
  onClose?: () => void;
  /** Modal width. Default: md. */
  size?: "sm" | "md" | "lg";
}

/** Configuration of `uiApi.drawer`. */
export interface DrawerConfig {
  /** Drawer title. */
  title: string;
  /** Content: text or React element. */
  content: React.ReactNode | string;
  /** Called when the drawer closes. */
  onClose?: () => void;
  /** Side the drawer opens on. Default: right. */
  position?: "left" | "right";
}

/** Configuration of `uiApi.confirm`. */
export interface ConfirmConfig {
  /** Confirmation title. */
  title: string;
  /** Question shown to the person. */
  message: string;
  /** Confirm button text. Default: Confirm. */
  confirmLabel?: string;
  /** Cancel button text. Default: Cancel. */
  cancelLabel?: string;
  /** Called when the person confirms. */
  onConfirm: () => void;
  /** Called when the person cancels. */
  onCancel?: () => void;
}

/** Options of `initializeSDK`. The home page already calls it for you; use only in development and tests. */
export interface SDKInitOptions {
  /** Platform origin, for example `https://tickets.company.com`. */
  baseUrl: string;
  /** Widget id, sent in the X-Widget-Id header. */
  widgetId: string;
  /** Workspace the widget is open in; goes as `workspace_slug` in every call. */
  workspaceSlug?: string;
}

/** Size of a widget in the home page grid, as a fraction of the width: 1/3, 1/2, 2/3 or 1/1. */
export type WidgetSize = "1/3" | "1/2" | "2/3" | "1/1";

/**
 * Content of the package's `manifest.json`. Plugin fields (`slug`,
 * `contributions`, `configSchema`) do not apply to widgets: the upload ignores them.
 * @example
 * {
 *   "name": "Support queue",
 *   "version": "1.0.0",
 *   "author": "IT team",
 *   "entry": "widget.js",
 *   "description": "Tickets in service, from most recent to oldest.",
 *   "permissions": ["worker-items.read", "stats.read"],
 *   "title": "Support queue",
 *   "defaultSize": "1/2"
 * }
 */
export interface WidgetManifest {
  /** Widget name. Together with `version`, it identifies the package: the same pair cannot be uploaded twice. Up to 255 characters. */
  name: string;
  /** Semver version `major.minor.patch`, digits only (1.0.0). Any other format rejects the package. */
  version: string;
  /** Who made the widget. Shown on the card and in the administration. Up to 255 characters. */
  author: string;
  /** Path, inside the zip, of the ES module with the React component as default export. E.g.: widget.js. */
  entry: string;
  /** One sentence about the widget, shown in Manage widgets. */
  description?: string;
  /** Permissions requested from the gateway, from those in WIDGET_PERMISSIONS. An unknown permission rejects the package. */
  permissions?: WidgetPermission[];
  /** Card title on the home page. Without it, `name` applies. Up to 80 characters. */
  title?: string;
  /** Size the widget enters the grid with: 1/3, 1/2, 2/3 or 1/1. Without it, 1/2. Any other value rejects the package. */
  defaultSize?: WidgetSize;
}

/** Props the home page passes to the widget component. */
export interface WidgetHomeProps {
  /** Current size of the card in the grid, for the widget to adapt its content. */
  size: WidgetSize;
}

/** Return value of every SDK data hook. */
export interface WidgetQueryResult<T> {
  /** The loaded data, or null while loading and on failure. */
  data: T | null;
  /** true while the query is in progress. */
  loading: boolean;
  /** Error message of the last query, or null. */
  error: string | null;
  /** Re-runs the query with the same parameters. */
  refetch: () => void;
}
