# Widget Development Guide

> **Version:** 1.0 — 2026-05-31  
> **Audience:** Developers who want to create custom widgets for the Plane Home.

---

## Overview

Home widgets are independent React components that appear at the top of the workspace home page. Each widget receives `workspaceSlug: string` as a prop and can fetch its own data via the API.

There are two kinds of widget:
- **Static widget**: embedded in the source code, always active.
- **Dynamic widget** *(future)*: configurable by the user on the management screen.

---

## 1. File Structure

```
apps/web/core/components/home/widgets/
├── my-widget.tsx            ← Your component here
├── my-work-items.tsx        ← Existing example
├── open-intakes.tsx
└── ...
```

---

## 2. Creating a Simple Widget

### 2.1 React Component

```tsx
// apps/web/core/components/home/widgets/my-widget.tsx
"use client";

import { useEffect, useState } from "react";
import type { THomeWidgetProps } from "@plane/types";

export function MyWidget({ workspaceSlug }: THomeWidgetProps) {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Fetch data from the API here
    fetch(`/api/workspaces/${workspaceSlug}/urgent-issues/`)
      .then((r) => r.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, [workspaceSlug]);

  if (loading) return <div className="h-32 animate-pulse rounded-xl border border-subtle bg-surface-2" />;

  return (
    <div className="rounded-xl border border-subtle bg-surface-1 p-4">
      <h3 className="mb-3 text-13 font-semibold">My Widget</h3>
      <ul>
        {data.map((item) => (
          <li key={item.id}>{item.name}</li>
        ))}
      </ul>
    </div>
  );
}
```

### 2.2 Register on the Dashboard

In `apps/web/core/components/home/home-dashboard-widgets.tsx`, import it and add it to the grid:

```tsx
import { MyWidget } from "./widgets/my-widget";

// ...inside the component's JSX:
{!isWikiApp && (
  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
    <MyWidget workspaceSlug={workspaceSlug.toString()} />
    {/* existing widgets */}
  </div>
)}
```

---

## 3. Widget with Custom Data (Widget API)

For widgets that need data straight from the database, use the `/widget-data/` endpoint.

### 3.1 Endpoint

```
POST /api/workspaces/{workspaceSlug}/widget-data/
Authorization: Bearer <token>
Content-Type: application/json
```

**Request body:**

```json
{
  "table": "issue",
  "select": {
    "id": true,
    "name": true,
    "priority": true,
    "state": {
      "select": { "name": true, "group": true }
    }
  },
  "where": {
    "priority": "urgent",
    "isDraft": false
  },
  "orderBy": { "updatedAt": "desc" },
  "take": 10
}
```

**Response:**

```json
{
  "table": "issue",
  "count": 3,
  "results": [
    { "id": "...", "name": "Critical bug", "priority": "urgent", "state": { "name": "In Progress", "group": "started" } }
  ]
}
```

### 3.2 Available Tables

| Table | Description |
|--------|-----------|
| `issue` | Work items |
| `issueComment` | Comments |
| `technicalVisit` | Technical visits |
| `entity` | Entities/clients |
| `project` | Projects |
| `state` | Workflow states |
| `label` | Labels |
| `cycle` | Cycles |
| `module` | Modules |
| `intakeIssue` | Intake records |
| `issueActivity` | Activities/history |

> **Security note:** The endpoint always filters by the authenticated user's `workspaceId` and excludes records with `deletedAt != null`. Sensitive fields (passwords, tokens) are blocked automatically.

### 3.3 Using the Endpoint in a Widget

```tsx
"use client";

import { useEffect, useState } from "react";
import type { THomeWidgetProps } from "@plane/types";
import { APIService } from "@/services/api.service";
import { API_BASE_URL } from "@plane/constants";

class WidgetDataService extends APIService {
  constructor() { super(API_BASE_URL); }
  
  query(slug: string, payload: {
    table: string;
    select?: object;
    where?: object;
    orderBy?: object;
    take?: number;
  }) {
    return this.post(`/api/workspaces/${slug}/widget-data/`, payload)
      .then((r) => r?.data?.results ?? [])
      .catch(() => []);
  }
}

const widgetDataService = new WidgetDataService();

export function MyCustomWidget({ workspaceSlug }: THomeWidgetProps) {
  const [items, setItems] = useState<any[]>([]);

  useEffect(() => {
    widgetDataService.query(workspaceSlug, {
      table: "technicalVisit",
      select: {
        id: true, city: true, scheduledDate: true, status: true,
        entity: { select: { name: true } },
      },
      where: { status: 0 },          // 0 = Scheduled
      orderBy: { scheduledDate: "asc" },
      take: 5,
    }).then(setItems);
  }, [workspaceSlug]);

  return (
    <div className="rounded-xl border border-subtle bg-surface-1 p-4">
      <h3 className="mb-3 text-13 font-semibold">Scheduled Visits</h3>
      {items.map((v) => (
        <div key={v.id} className="py-1 text-13">
          {v.entity?.name} — {v.city} — {new Date(v.scheduledDate).toLocaleDateString("en-US")}
        </div>
      ))}
    </div>
  );
}
```

---

## 4. Best Practices

### 4.1 Loading state
Always show a loading skeleton:

```tsx
if (loading) return <div className="h-32 animate-pulse rounded-xl border border-subtle bg-surface-2" />;
```

### 4.2 Empty state
Show nothing (or a simple message) when there is no data:

```tsx
if (items.length === 0) return (
  <div className="rounded-xl border border-subtle bg-surface-1 p-8 text-center text-13 text-secondary">
    No items found.
  </div>
);
```

### 4.3 Navigation links
Use Next.js `Link` for internal navigation:

```tsx
import Link from "next/link";

<Link href={`/${workspaceSlug}/projects/${item.project?.id}/issues/${item.id}/`}>
  {item.name}
</Link>
```

### 4.4 Polling (periodic refresh)
For real-time data, use `setInterval` with cleanup:

```tsx
useEffect(() => {
  load();
  const interval = setInterval(load, 60_000); // Every 60s
  return () => clearInterval(interval);
}, [workspaceSlug]);
```

### 4.5 Limiting requests
Use `take` to limit the number of results and avoid slowness:

```json
{ "table": "issue", "take": 20 }
```

---

## 5. Design System

Use Plane's utility classes for visual consistency:

| Purpose | Class |
|-----------|--------|
| Container | `rounded-xl border border-subtle bg-surface-1 p-4` |
| Title | `text-13 font-semibold text-primary` |
| Subtitle/label | `text-11 text-tertiary` |
| Primary text | `text-13 text-primary` |
| Secondary text | `text-13 text-secondary` |
| Loading skeleton | `h-32 animate-pulse rounded-xl border border-subtle bg-surface-2` |
| List item hover | `hover:bg-surface-2 rounded-md px-2 py-1.5` |

---

## 6. Complete Example

See working examples in:

- `apps/web/core/components/home/widgets/my-work-items.tsx` — List of work items
- `apps/web/core/components/home/widgets/open-intakes.tsx` — Open intakes
- `apps/web/core/components/home/widgets/critical-issues.tsx` — Urgent tickets
- `apps/web/core/components/home/widgets/upcoming-dates.tsx` — Upcoming due dates

---

## 7. Checklist for Publishing a New Widget

- [ ] Component created in `apps/web/core/components/home/widgets/`
- [ ] Exports the function with `THomeWidgetProps` as its prop
- [ ] Has a loading state
- [ ] Has an empty state
- [ ] Is registered in `home-dashboard-widgets.tsx`
- [ ] Tested locally
- [ ] Does not call external APIs (only `/api/workspaces/...`)
- [ ] Does not store sensitive data in local state
