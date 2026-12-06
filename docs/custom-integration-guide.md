# Custom Integrations Guide

Custom integrations let administrators create automation logic via **asynchronous JavaScript**, executed when an external webhook is received. Ideal for integrating legacy systems (SAC, ERP, etc.) with Plane without needing additional middleware.

---

## Overview

```
External system  ──POST──►  /api/webhooks/receive/:slug/:hook_id/
                                      │
                              Runs your JS
                                      │
                          executePrismaAction(...)
                                      │
                              makeLog(...)  ← mandatory at the end
```

---

## Creating an Integration

1. Go to **Settings → Custom integrations**
2. Click **New integration**
3. Fill in the name, description and the JS code
4. Note the generated **receiving URL** and **secret**

---

## JS Code Structure

```js
async function action() {
  // Variables injected automatically:
  //   body       — webhook body (JS object)
  //   headers    — HTTP headers (object of strings)
  //   sourceIp   — source IP (string)
  //   executePrismaAction({ table, operation, data?, options? })
  //   makeLog({ status?, error? })  ← MUST be called at the end
  //   importModule("node:crypto")   ← for built-in Node.js modules

  // Your logic here...

  await makeLog({ status: "success" });
}
```

> ⚠️ **The `action()` function is the only one that will be executed. Do not rename or remove it.**

---

## `executePrismaAction`

Runs database operations safely.

### Signature

```ts
executePrismaAction({
  table: string,        // Prisma table name (see list below)
  operation: "retrieve" | "insert" | "update" | "delete",
  data?: Record<string, any>,     // Required for insert/update
  options?: {
    where?: Record<string, any>,  // Filters
    select?: Record<string, any>, // Fields to return
    orderBy?: Record<string, any>,
    take?: number,                // Maximum records (default: 50, maximum: 500)
    id?: string,                  // For update/delete by a specific ID
  },
})
```

### Allowed tables

| Table | Description |
|--------|-----------|
| `issue` | Work items |
| `issueComment` | Comments |
| `technicalVisit` | Technical visits |
| `entity` | Entities (clients/city halls) |
| `project` | Projects |
| `state` | Workflow states |
| `label` | Labels |
| `cycle` | Cycles |
| `module` | Modules |
| `intakeIssue` | Intakes (incoming requests) |
| `issueActivity` | Activity log |
| `customWebhookAuditLog` | Webhook log (read-only recommended) |

> **Security:** Sensitive fields (`password`, `apiKey`, etc.) are automatically blocked.  
> All operations are scoped to the workspace — `workspaceId` is always injected.

---

## Examples

### 1. Create an intake from an external ticket number

```js
async function action() {
  // Extract the ticket number from the body
  const rawNum = body.chamado_numero ?? body.ticket_id ?? "";

  // Validate format: e.g. "2024-000123" or "123"
  const match = rawNum.match(/^(?:\d{4}-)?(\d+)$/);
  if (!match) {
    await makeLog({ status: "error", error: `Invalid number: ${rawNum}` });
    return;
  }
  const ticketNum = match[1];

  // Find the project by its identifier
  const projects = await executePrismaAction({
    table: "project",
    operation: "retrieve",
    options: { where: { identifier: "SAC" }, take: 1 },
  });
  if (!projects.length) {
    await makeLog({ status: "error", error: "SAC project not found" });
    return;
  }
  const project = projects[0];

  // Create the intake
  const intakeName = body.assunto ?? `Ticket #${ticketNum}`;
  await executePrismaAction({
    table: "issue",
    operation: "insert",
    data: {
      projectId: project.id,
      name: intakeName,
      legacyTicketNumber: ticketNum,
      priority: body.urgente ? "urgent" : "none",
    },
  });

  await makeLog({ status: "success" });
}
```

### 2. Update technical visit status via a digital signature webhook

```js
async function action() {
  // The signature platform's webhook sends signatureId and status
  const { signature_id, status } = body;

  if (status !== "completed") {
    await makeLog({ status: "success" });
    return;
  }

  // Find the visit with that requestId
  const visits = await executePrismaAction({
    table: "technicalVisit",
    operation: "retrieve",
    options: { where: { signatureRequestId: signature_id }, take: 1 },
  });

  if (!visits.length) {
    await makeLog({ status: "error", error: `Visit not found for signature ${signature_id}` });
    return;
  }

  // Mark as completed
  await executePrismaAction({
    table: "technicalVisit",
    operation: "update",
    options: { id: visits[0].id },
    data: { status: "completed", completedAt: new Date().toISOString() },
  });

  await makeLog({ status: "success" });
}
```

### 3. Multiple chained operations

```js
async function action() {
  const entityCnpj = body.cnpj?.replace(/\D/g, "");

  // 1. Find the entity by CNPJ (Brazilian company tax ID)
  const entities = await executePrismaAction({
    table: "entity",
    operation: "retrieve",
    options: { where: { cnpj: entityCnpj }, take: 1 },
  });

  if (!entities.length) {
    await makeLog({ status: "error", error: "Entity not found" });
    return;
  }

  // 2. Find the open tickets of that entity
  const openIssues = await executePrismaAction({
    table: "issue",
    operation: "retrieve",
    options: {
      where: { entityId: entities[0].id },
      take: 10,
      orderBy: { createdAt: "desc" },
    },
  });

  // 3. Comment on each open ticket
  for (const issue of openIssues) {
    await executePrismaAction({
      table: "issueComment",
      operation: "insert",
      data: {
        issueId: issue.id,
        commentHtml: `<p>Automatic update: ${body.message}</p>`,
        commentStripped: body.message,
        projectId: issue.projectId,
      },
    });
  }

  await makeLog({ status: "success" });
}
```

---

## `makeLog`

Records the execution in the audit log. **It must be called at the end of every execution, successful or with an error.**

```js
await makeLog();                            // default status: "success"
await makeLog({ status: "success" });
await makeLog({ status: "error", error: "error description" });
```

The log records: source IP, headers, request body, status and execution time.

---

## Importing Node.js Modules

Only built-in modules are allowed through `importModule`:

```js
const { createHash } = await importModule("node:crypto");
const hash = createHash("sha256").update(body.token).digest("hex");
```

**Allowed modules:** `node:crypto`, `node:url`, `node:path`, `node:util`, `node:querystring`

---

## Signature Verification (HMAC)

To make sure the webhook came from the right system, use the secret generated when creating the integration:

```js
async function action() {
  const { createHmac } = await importModule("node:crypto");

  // The external system must send an X-Signature header with HMAC-SHA256
  const expected = createHmac("sha256", "YOUR_SECRET")
    .update(JSON.stringify(body))
    .digest("hex");

  const received = headers["x-signature"] ?? "";

  if (received !== expected) {
    await makeLog({ status: "error", error: "Invalid signature" });
    return;
  }

  // ... logic after validation
  await makeLog({ status: "success" });
}
```

---

## Audit Logs

Go to **Settings → Custom integrations** and click **View logs** next to the integration to see the execution history.

Each log contains:
- Execution date/time
- Source IP
- Headers (sanitized)
- Request body (first 10,000 chars)
- Status (`success` / `error`)
- Error message (if any)
- Execution time (ms)

---

## Limitations

| Limit | Value |
|--------|-------|
| Maximum body stored in the log | 10,000 chars |
| Maximum headers in the log | 2,000 chars |
| Records per `retrieve` | 500 |
| Importable modules | Node.js built-ins only |
| Accessible tables | List above |
| Blocked fields | `password`, `apiKey`, `token`, etc. |

---

## Best Practices

1. **Always call `makeLog()`**, even on errors or early returns
2. **Validate the body** before running database operations
3. **Use the HMAC secret** to authenticate requests from external systems
4. **Do not store secrets in the JS code**; use the database's secure fields if needed
5. **Test with small real data** before enabling in production
