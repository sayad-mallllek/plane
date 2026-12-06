/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { Mail, MessageCircle, MessageSquare } from "lucide-react";
import { EProductSubscriptionEnum } from "@plane/types";
// plane imports
import { cn } from "@plane/utils";

export type TPlanFeatureData = React.ReactNode | boolean | null;

// TODO: we should change this type and use TProductSubscriptionType instead. Need changes in common constants.
export type TPlanePlans = "free" | "one" | "pro" | "business" | "enterprise";

export type TPlanDetail = {
  id: EProductSubscriptionEnum;
  name: React.ReactNode;
  monthlyPrice?: number;
  yearlyPrice?: number;
  monthlyPriceSecondaryDescription?: React.ReactNode;
  yearlyPriceSecondaryDescription?: React.ReactNode;
  buttonCTA?: React.ReactNode;
  isActive: boolean;
};

type TPlanFeatureDetails = {
  title: React.ReactNode;
  description?: React.ReactNode;
  selfHostedDescription?: React.ReactNode;
  comingSoon?: boolean;
  selfHostedOnly?: boolean;
  cloud: Record<TPlanePlans, TPlanFeatureData>;
  "self-hosted"?: Record<TPlanePlans, TPlanFeatureData>;
};

type TPlansComparisonDetails = {
  id: string;
  title: React.ReactNode;
  comingSoon?: boolean;
  cloudOnly?: boolean;
  selfHostedOnly?: boolean;
  features: TPlanFeatureDetails[];
};

type PlanePlans = {
  planDetails: Record<TPlanePlans, TPlanDetail>;
  planHighlights: Record<TPlanePlans, string[]>;
  planComparison: TPlansComparisonDetails[];
};

function ForumIcon({ className }: { className?: string }) {
  return <MessageSquare className={cn(className, "size-5 text-secondary")} />;
}

export function ComingSoonBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "w-fit rounded-sm bg-accent-primary px-1.5 py-0.5 text-9 font-semibold whitespace-nowrap text-on-color",
        className
      )}
    >
      COMING SOON
    </span>
  );
}

export const PLANS_LIST: TPlanePlans[] = ["free", "one", "pro", "business", "enterprise"];

export const PLANS_COMPARISON_LIST: TPlansComparisonDetails[] = [
  {
    id: "project-work-tracking",
    title: "Project and work tracking",
    features: [
      {
        title: "Projects",
        description: "Add projects to house tickets, cycles and modules.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Tickets",
        description: "Add work through tickets, set properties for tracking and add to\ncycles or modules.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Comments",
        description: "Respond to work items, @mention members, and brainstorm\ntogether without leaving Avião.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Cycles",
        description: "Track work in defined periods with different frequencies.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Modules",
        description: "Group repeatable work into modules with their own\nowners.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Requests",
        description:
          "See suggestions and feedback from viewers and\nguests before deciding to add them to your\nproject.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Estimativas",
        description: "Measure effort in points in a system that works for\nyou.",
        cloud: {
          free: "Basic",
          one: "Basic",
          pro: "Advanced",
          business: "Advanced",
          enterprise: "Advanced",
        },
      },
    ],
  },
  {
    id: "project-work-management",
    title: "Project and work management",
    features: [
      {
        title: "Bulk operations",
        description: "Add several tickets to cycles or modules, transfer them\nor edit their properties.",
        cloud: {
          free: false,
          one: "Limited properties",
          pro: "All properties",
          business: (
            <span className="flex flex-col items-end gap-1 lg:items-center">
              <ComingSoonBadge />
              Ticket transfers and conversions
            </span>
          ),
          enterprise: (
            <span className="flex flex-col items-end gap-1 lg:items-center">
              <ComingSoonBadge />
              Ticket transfers and conversions
            </span>
          ),
        },
      },
      {
        title: "Time tracking and timesheets",
        description: "Track time per ticket, see aggregated reports and\nfilter as needed.",
        cloud: {
          free: false,
          one: "Basic",
          pro: "Historical timesheets",
          business: "Historical timesheets\nand approvals",
          enterprise: "Historical timesheets\nand approvals",
        },
      },
      {
        title: "Active cycles",
        description: "See all running cycles across all projects or, soon, in\na single project.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Ticket types",
        description: "Create your own ticket types with their own\nproperties.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Custom properties",
        description: "Create your own properties and apply them to your\nworkspace or project.",
        cloud: {
          free: false,
          one: false,
          pro: "Custom properties\nper project",
          business: "Properties per workspace\nand roll-ups",
          enterprise: "Properties per workspace\nand roll-ups",
        },
      },
      {
        title: "Gantt dependencies",
        description: "Adjust the schedules of dependent tickets visually in\nour Gantt layout.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Ticket transfers",
        description: "Move a ticket from one project or cycle to\nanother.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Automatic cycle item transfer",
        description:
          "Transfer incomplete tickets from a completed cycle\nto the next cycle or to the project's default state. ",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Epics",
        description: "Organize long-term work into epics that house tickets,\ncycles and modules.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Iniciativas",
        description: "Create initiatives to group several epics.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Marcos",
        description:
          "Add milestones to Projects, Epics and Initiatives to keep your\nteam on track and report progress.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Module overview",
        description: "As with cycle overviews, see relevant details and\nprogress charts for each module.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Automatic assignment in modules",
        description: "Choose assignment rules for tickets in a\nmodule, including Linear, Round robin or Capacity.",
        cloud: {
          free: false,
          one: false,
          pro: "Linear",
          business: "Round robin and Capacity",
          enterprise: "Round robin and Capacity",
        },
      },
      // {
      //   title: "Project overview",
      //   description: "See real-time snapshots of your project with\nessential metrics.",
      //   comingSoon: true,
      //   cloud: {
      //     free: false,
      //     one: false,
      //     pro: true,
      //     business: true,
      //     enterprise: true,
      //   },
      // },
      {
        title: "Public, private and secret projects",
        description:
          "Public projects are visible and accessible to\neveryone. Private ones are visible but need approval\nto join. Secret projects are neither visible nor accessible.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Project states",
        description:
          "See all projects distributed by states that highlight\nthe ones that need attention and the ones that are on track.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      // {
      //   title: "Project updates",
      //   description:
      //     "Keep stakeholders informed with a dedicated space\nfor updates visible to everyone in the project.",
      //   comingSoon: true,
      //   cloud: {
      //     free: false,
      //     one: false,
      //     pro: true,
      //     business: true,
      //     enterprise: true,
      //   },
      // },
      {
        title: "Predefined ticket templates",
        description:
          "Choose from the available ticket templates that\ncustomize ticket types and properties for various\nuse cases.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Team cycles",
        description: "See several cycles across several projects at once.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Project templates",
        description: "Save states, workflows, automations and other\nproject settings in templates.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Baselines and deviations",
        description: "Set baselines for the progress of your projects\nand focus on the deviations.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Scheduled communications",
        description: "Schedule reports, notifications and messages to\nthird-party tools.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Request owners",
        description: "Assign approved requests to a member by\ndefault.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Custom SLAs",
        description: "Define SLA matrices for time-sensitive tickets.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Request forms",
        description: "Receive requests from web forms\naccessible externally.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Emails to requests",
        description: "Get an email address to log requests\ndirectly into a project's Requests.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "visualization",
    title: "View",
    features: [
      {
        title: "Layouts",
        description:
          "Choose between List, Board, Calendar,\nGantt or Spreadsheet layouts for your tickets.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Views",
        description: "Save sorting, filter and display options of a layout in a\nview.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Shared views",
        description: "Choose some members to share a view with.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Publish views",
        description: "Publish a view on the Internet and let your customers\ninteract with it.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Dashboards and widgets",
        description: "Create your own dashboards with custom widgets\nand data types.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "analytics-reports",
    title: "Analytics and reports",
    features: [
      {
        title: "Progress charts",
        description:
          "Track progress in cycles, modules, and overviews\nthroughout Avião without switching to dashboards\nor Analytics.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Cycle reports",
        description: "Get on-demand cycle reports during and after a\ncycle. Revisit the reports at any time through permanent links.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Insights",
        description: "Retrospective, on-demand insights and forecasts.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      // {
      //   title: "Time capsule",
      //   description: "Go back along your project's timeline and see snapshots of\nspecific moments.",
      //   comingSoon: true,
      //   cloud: {
      //     free: false,
      //     one: false,
      //     pro: false,
      //     business: true,
      //     enterprise: true,
      //   },
      // },
      {
        title: "Advanced page analytics",
        description: "See who is viewing, sharing and commenting on\nyour pages, plus other useful information.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Custom reports",
        description: "Generate reports by any dimension and metric\nacross your whole project or workspace.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "navigation",
    title: "Navigation",
    features: [
      {
        title: "Power K",
        description: "Access a keyboard-first gateway to almost anything\nin Avião.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      // {
      //   title: "Pesquisa",
      //   description: "Search through natural-language queries, operators or\nPQL",
      //   cloud: {
      //     free: "Basic text search",
      //     one: "Basic text search",
      //     pro: (
      //       <span className="flex flex-col items-end lg:items-center gap-1">
      //         <span className="bg-[#3f76ff] text-on-color font-semibold text-9 p-0.5 w-fit whitespace-nowrap rounded-xs">
      //           COMING SOON
      //         </span>
      //         Operator capsules from text or PQL
      //       </span>
      //     ),
      //     business: (
      //       <span className="flex flex-col items-end lg:items-center gap-1">
      //         <span className="bg-[#3f76ff] text-on-color font-semibold text-9 p-0.5 w-fit whitespace-nowrap rounded-xs">
      //           COMING SOON
      //         </span>
      //         Operator capsules from text or PQL
      //       </span>
      //     ),
      //     enterprise: (
      //       <span className="flex flex-col items-end lg:items-center gap-1">
      //         <span className="bg-[#3f76ff] text-on-color font-semibold text-9 p-0.5 w-fit whitespace-nowrap rounded-xs">
      //           COMING SOON
      //         </span>
      //         Operator capsules from text or PQL
      //       </span>
      //     ),
      //   },
      // },
      {
        title: "PQL",
        description:
          "Write Avião Query Language in search with support\nfor Boolean operators. Soon, you can write natural\nlanguage queries.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "workspace-user-management",
    title: "Workspace and user management",
    features: [
      {
        title: "Member limit",
        description: "Number of seats that can use the project and work management features",
        selfHostedDescription: "Number of users supported by our standard infrastructure\nScale up the infrastructure to have more users",
        cloud: {
          free: "12",
          one: "",
          pro: "Ilimitado",
          business: "Ilimitado",
          enterprise: "Ilimitado",
        },
        "self-hosted": {
          free: "~50",
          one: "~50",
          pro: "~200",
          business: "~200",
          enterprise: "Ilimitado",
        },
      },
      {
        title: "Cargos",
        description: "Choose one of the four predefined roles or create\ncustom roles with RBAC.",
        cloud: {
          free: "Basic",
          one: "Basic",
          pro: "Predefined roles",
          business: "RBAC",
          enterprise: "GAC",
        },
      },
      {
        title: "Convidados",
        description: "Let some users see everything or only their own tickets in\na project.",
        cloud: {
          free: false,
          one: "5 per paid member",
          pro: "5 per paid member",
          business: "5 per paid member",
          enterprise: "5 per paid member",
        },
      },
      {
        title: "Approvals",
        description: "Set workspace, project and ticket type approvals for\ndesignated administrators.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Admin interface",
        description: "Get an administrative overview to manage workspace\nand project settings.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Workspace activity logs",
        description: "See filterable activity logs for your entire\nworkspace.",
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Audit logs via API",
        description: "See a full-workspace audit log and use APIs to flag\nAvião activity in compliance systems.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "automations-workflows",
    title: "Automations and workflows",
    features: [
      {
        title: "Trigger and action",
        description: "Choose one trigger and a matching action per\nautomation flow.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Decision and loop automation",
        description: "Use actions as triggers indefinitely in an\nautomation flow.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Number of automations",
        description: "Total number of automation flows in your\nworkspace",
        cloud: {
          free: false,
          one: false,
          pro: "5,000",
          business: "10,000",
          enterprise: "Ilimitado",
        },
      },
    ],
  },
  {
    id: "knowledge-management",
    title: "Knowledge management",
    features: [
      {
        title: "Pages",
        description: "Create knowledge bases for your teams that are\naccessible and shareable.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Real-time collaboration",
        description: "Edit a page together with members of your project,\nteam or workspace.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Ticket embedding",
        description: "Embed tickets from any project you are a\nmember of.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Link to tickets",
        description: "Link pages to tickets in a separate section in the ticket\ndetails.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Publicar",
        description:
          "Publish your pages on the web for external users and let\nthem comment without entering your workspace.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Exports",
        description: "Export page content to PDFs or Word-compatible\ndocuments.",
        cloud: {
          free: false,
          one: false,
          pro: "One download\nat a time",
          business: "Queued downloads",
          enterprise: "Queued downloads",
        },
      },
      {
        title: "Modelos",
        description: "Use pages as templates for your project, team or\nworkspace.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Versions",
        description: "See restorable versions of your page edits.",
        cloud: {
          free: false,
          one: false,
          pro: "2 days",
          business: "3 months",
          enterprise: "Ilimitado",
        },
      },
      {
        title: "Databases and formulas",
        description:
          "Insert databases and formulas in a page without\nworrying about losing text, images or other types of\ncontent.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Nested pages",
        description: "Pages within a page; organize your pages\nhowever you see fit for progressive\ndisclosure.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: "Word-compatible and other format downloads",
          enterprise: "Word-compatible and other format downloads",
        },
      },
    ],
  },
  {
    id: "importers",
    title: "Importadores",
    features: [
      {
        title: "Jira",
        description: "Import your tickets and members from Jira.",
        cloud: {
          free: "No custom properties",
          one: "No custom properties",
          pro: "With custom properties",
          business: "With custom properties",
          enterprise: "With custom properties",
        },
      },
      {
        title: "GitHub",
        description: "Import your tickets and members from GitHub.",
        cloud: {
          free: "No custom properties",
          one: "No custom properties",
          pro: "With custom properties",
          business: "With custom properties",
          enterprise: "With custom properties",
        },
      },
    ],
  },
  {
    id: "integrations",
    title: "Integrations",
    comingSoon: true,
    features: [
      {
        title: "GitHub",
        description:
          "Sync Avião work items and states to GitHub work items and\nstates. Update GitHub automatically with activity\nfrom Avião and vice-versa.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Slack",
        description: "Get Avião activity in Slack and use / commands in\nSlack to make changes in Avião.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Zapier",
        description: "Run if-then-else automations using Zapier.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Zendesk",
        description: "Create Avião work items from Zendesk tickets.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Freshdesk",
        description: "Create Avião work items from Freshdesk tickets.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "storage",
    title: "Armazenamento",
    cloudOnly: true,
    features: [
      {
        title: "Storage",
        description: "Total storage allowed per workspace",
        cloud: {
          free: "5GB",
          one: false,
          pro: "1 TB",
          business: "5 TB",
          enterprise: "Personalizado",
        },
      },
      {
        title: "Maximum file size",
        description: "Limit for uploads in your workspace",
        cloud: {
          free: "5 MB",
          one: false,
          pro: "100 MB",
          business: "200 MB",
          enterprise: "Personalizado",
        },
      },
    ],
  },
  {
    id: "security",
    title: "Security",
    features: [
      {
        title: "SAML",
        description: "Get the officially supported SAML implementation\nand make Avião secure with any IdP.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "OIDC",
        description: "Get the officially supported OIDC implementation\nand make Avião secure with any IdP.",
        selfHostedOnly: true,
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Domain security",
        description:
          "Choose other domains that can authenticate into\nyour Avião workspace or restrict all but one domain.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Two-factor authentication and passkeys",
        description: "Secure your Avião workspace with device-\ndependent two-factor authentication and passkeys. ",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Password policy",
        description: "Set custom password policies according to your\ncompliance requirements.",
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "LDAP",
        description: "Get our official LDAP implementation and secure\nyour Avião workspace with your LDAP server.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: false,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "self-hosted",
    title: "Auto-hospedado",
    selfHostedOnly: true,
    features: [
      {
        title: "God Mode",
        description: "Manage your self-hosted Avião instance better with\nan instance admin interface.",
        cloud: {
          free: true,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "One-click deployment",
        description: "Install and deploy your self-hosted Avião to any\nprivate cloud with a single-line command.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Digital Ocean Marketplace app",
        description: "Get our Digital Ocean-compatible app in their\nmarketplace.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Heroku Platform app",
        description: "Get our Heroku Platform-compatible app and deploy\nto Heroku easily.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "AWS AMI",
        description: "Get our AMI-compatible app in the\nAWS marketplace.",
        cloud: {
          free: false,
          one: true,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
      {
        title: "Private deployments",
        description: "Get our Cloud app hosted in a private cloud\nmanaged by us.",
        comingSoon: true,
        cloud: {
          free: false,
          one: false,
          pro: false,
          business: false,
          enterprise: true,
        },
      },
    ],
  },
  {
    id: "support",
    title: "Suporte",
    features: [
      {
        title: "Canais",
        description: "Get access to one or more support channels\naccording to your plan.",
        cloud: {
          free: (
            <>
              <ForumIcon className="size-4" />
            </>
          ),
          one: (
            <div className="flex items-center gap-1">
              <Mail className="size-4 flex-shrink-0" />
              <ForumIcon className="size-4 flex-shrink-0" />
            </div>
          ),
          pro: (
            <div className="flex items-center gap-1">
              <Mail className="size-4 flex-shrink-0" />
              <ForumIcon className="size-4 flex-shrink-0" />
              <MessageCircle className="size-4 flex-shrink-0" />
            </div>
          ),
          business: "Full suite of\nprofessional services",
          enterprise: "Full suite of\nprofessional services",
        },
      },
      {
        title: "SLA",
        description: (
          <>
            Get business-friendly SLAs with higher plans. SLAs are by priority of work item and tiers{" "}
            <a href="https://plane.so/talk-to-sales" target="_blank" rel="noopener noreferrer" className="underline">
              can be requested
            </a>
            .
          </>
        ),
        cloud: {
          free: false,
          one: false,
          pro: true,
          business: true,
          enterprise: true,
        },
      },
    ],
  },
];

export const PLANE_PLANS: PlanePlans = {
  planDetails: {
    free: {
      id: EProductSubscriptionEnum.FREE,
      name: "Free",
      monthlyPrice: 0,
      yearlyPrice: 0,
      isActive: true,
    },
    one: {
      id: EProductSubscriptionEnum.ONE,
      name: "One",
      monthlyPrice: 799,
      yearlyPrice: 799,
      monthlyPriceSecondaryDescription: "per workspace",
      yearlyPriceSecondaryDescription: "per workspace",
      buttonCTA: "Upgrade",
      isActive: false,
    },
    pro: {
      id: EProductSubscriptionEnum.PRO,
      name: "Pro",
      monthlyPrice: 8,
      yearlyPrice: 6,
      monthlyPriceSecondaryDescription: "billed monthly",
      yearlyPriceSecondaryDescription: "billed annually",
      buttonCTA: "Upgrade",
      isActive: true,
    },
    business: {
      id: EProductSubscriptionEnum.BUSINESS,
      name: "Business",
      monthlyPriceSecondaryDescription: "billed monthly",
      yearlyPriceSecondaryDescription: "billed annually",
      buttonCTA: "Talk to sales",
      isActive: false,
    },
    enterprise: {
      id: EProductSubscriptionEnum.ENTERPRISE,
      name: "Enterprise",
      monthlyPriceSecondaryDescription: "billed monthly",
      yearlyPriceSecondaryDescription: "billed annually",
      buttonCTA: "Talk to sales",
      isActive: false,
    },
  },
  planHighlights: {
    free: ["Up to 12 users", "Pages", "Unlimited projects", "Unlimited cycles and modules"],
    one: ["Up to 50 users", "OIDC and SAML", "Active cycles", "Limited time tracking"],
    pro: ["Unlimited users", "Custom tickets and properties", "Ticket templates", "Full time tracking"],
    business: ["RBAC", "Project templates", "Baselines and deviations", "Custom reports"],
    enterprise: ["Private and managed deployments", "GAC", "LDAP support", "Databases and formulas"],
  },
  planComparison: PLANS_COMPARISON_LIST,
};
