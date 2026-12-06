/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * Whitelabel branding.
 *
 * This fork ("Avião") is whitelabel-ready: change the product name, tagline and
 * URLs from a single place. Override at build time with VITE_ env vars (the same
 * mechanism the rest of the web app uses), or just edit the defaults below.
 *
 *   VITE_APP_NAME=Avião
 *   VITE_APP_TAGLINE="Ticket, visit and project management"
 *   VITE_APP_URL=https://app.example.com
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Product / brand name. Single switch point for whitelabel builds. */
export const APP_NAME = process.env.VITE_APP_NAME || "Avião";
/** Short tagline shown alongside the product name. */
export const APP_TAGLINE = process.env.VITE_APP_TAGLINE || "Ticket, visit and project management";
/** Marketing / app URL. */
export const APP_URL = process.env.VITE_APP_URL || "https://www.qualitysistemas.com.br";

/**
 * Support channels. The product help links ("?" menu, error screen,
 * maintenance, terms) point here — the fork does not talk to Plane support.
 * The email lives in `endpoints.ts` (SUPPORT_EMAIL), together with the other URLs.
 * Override by env: VITE_SUPPORT_SITE / VITE_DOCS_URL.
 */
export const SUPPORT_SITE = process.env.VITE_SUPPORT_SITE || APP_URL;
export const DOCS_URL = process.env.VITE_DOCS_URL || SUPPORT_SITE;

/** Legal links shown on the sign-in screen. Override by env when dedicated pages exist. */
export const TERMS_URL = process.env.VITE_TERMS_URL || SUPPORT_SITE;
export const PRIVACY_URL = process.env.VITE_PRIVACY_URL || SUPPORT_SITE;

export const SITE_NAME = `${APP_NAME} | ${APP_TAGLINE}`;
export const SITE_TITLE = `${APP_NAME} | ${APP_TAGLINE}`;
export const SITE_DESCRIPTION =
  "Ticket, service and technical visit system by Quality Sistemas: triage, follow-up and metrics in one place";
export const SITE_KEYWORDS =
  "tickets, service desk, service, support, project management, triage, kanban, cycles, modules, SLA, quality sistemas";
export const SITE_URL = APP_URL;
export const TWITTER_USER_NAME = `${APP_NAME} | ${APP_TAGLINE}`;

// Publish (Spaces) metadata
export const SPACE_SITE_NAME = `${APP_NAME} Publish | Make your boards and roadmaps public with one click.`;
export const SPACE_SITE_TITLE = `${APP_NAME} Publish | Make your boards public with one click`;
export const SPACE_SITE_DESCRIPTION = `${APP_NAME} Publish is a customer feedback management tool.`;
export const SPACE_SITE_KEYWORDS =
  "tickets, customer feedback, public boards, roadmap, project management, kanban, quality sistemas";
export const SPACE_SITE_URL = APP_URL;
export const SPACE_TWITTER_USER_NAME = APP_NAME;
