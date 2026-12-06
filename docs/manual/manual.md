---
title: "Avião — User Manual"
subtitle: "Ticketing, support and technical visits system"
author: "Quality Sistemas"
lang: en
---

\newpage

# Before you start

**Avião** is Quality Sistemas' ticketing system. It replaces the old SAC (service
desk) and brings together in one place everything that used to be scattered:
ticket intake and triage, development tracking, technical visits, WhatsApp
support, indicators and the audit trail required by the LGPD (the Brazilian data
protection law).

This manual was written for people who **have never opened the system**. It starts
with the basics, shows each screen with a real image and only then moves on to
administration topics. You can read it from start to finish or jump straight to
the chapter for your day-to-day work using the table of contents.

## The three parts of the system

You will hear these three names; it is worth knowing the difference from the start:

| Part | Where it is | What it is for |
|---|---|---|
| **Application** | `http://10.1.2.12` | Where the work happens: tickets, support, visits, indicators. |
| **Workspace settings** | User menu → *Settings* | Team rules: who joins, what each role can do, SLA, entities, printing, audit. |
| **God-mode** | `http://10.1.2.12/god-mode` | Installation panel: e-mail, sign-in methods, AI, workspaces. Instance administrators only. |

## The vocabulary

The system started from an international codebase and was fully translated. These
terms show up all the time:

| Term | What it is |
|---|---|
| **Ticket** | The unit of work. Every request, bug, question or improvement becomes a ticket. |
| **System** (or project) | Each Quality product: Contabilidade, Siart, Folha de Pagamento (Payroll)… A ticket always belongs to a system. |
| **Request** | A request that has **not** been triaged yet. It only becomes a ticket when someone accepts it. |
| **Entity** | The served client (city hall, city council, consortium, institute). |
| **State** | The board column: Triage, Under Review, To Do, In Development, In Test, Completed, plus Pending and Cancelled, outside the normal path. |
| **Assignee** | Whoever has to resolve the ticket right now. |
| **Cycle** | A time window (sprint) with a set of tickets. |
| **Module** | A thematic grouping of tickets within a system. |
| **Workspace** | All of Quality inside the system. You only have one. |

## How work flows

```
  Request ─► Triage ─► Under Review ─► To Do ─► In Development ─► In Test ─► Completed
  (client,    (Quality,   (Quality,      (IT      (IT)            (Quality)
   support,    no owner)   with owner)    queue)
   WhatsApp)
```

Outside this path there are two more states: **Pending**, for what was accepted
but has not entered the queue yet, and **Cancelled**, for what will not be done.

**Triage is the queue of what has no owner yet.** A ticket stays in Triage
while nobody from Quality has taken it; as soon as someone becomes the
assignee, it moves to **Under Review**. It is not the ticket type or the
client that decides: it is having an assignee or not.

Who can move a ticket from one state to another depends on the person's
**role**. See [Roles and permissions](#roles-and-permissions).

\newpage

# Signing in

Signing in has two steps: first the e-mail, then the password.

![Sign-in screen](img/01-login.png)

Type the corporate e-mail and press **Enter**; there is no need to click the
button. The system recognizes the account and asks for the password.

![Enter the password](img/02-login-senha.png)

> **Forgot your password?** Use *Forgot my password* on the second screen. If the
> e-mail does not arrive, any administrator can reset it in **Settings → Members**.

\newpage

# Home page

It is the first screen after signing in, and it answers "what do I do now?".

![Home page](img/03-inicio.png)

The greeting shows the date, the time and **a sentence about your day**: how many
tickets are overdue, how many are due today or how many are with you.

## The indicator strip

Six clickable numbers. Clicking any of them takes you to the listing already
filtered.

| Indicator | What it counts |
|---|---|
| **My work items** | Everything open assigned to you |
| **Overdue** | Your tickets past their due date; turns red when there is any |
| **Due today** | Your tickets due today |
| **Opened by me** | What you opened and is still open |
| **Awaiting triage** | Requests waiting for an answer in your systems |
| **Completed (7 days)** | What the team delivered in the last week |

All of them count **only within the systems you take part in**: the home page is
your view of the day, not a dashboard for the whole company.

## The two columns

On the left is what requires action: **Past due** (shown only when something is
overdue), **My work items** and **Open requests**. On the right, the
context: **My queue** (a bar with the distribution by state and by
priority), **Upcoming due dates** and **Quick links**.

## The urgent tickets banner

When there is an open ticket with **Urgent** priority, a strip appears at the
top of every screen with the code and the title. It disappears when the ticket
stops being urgent or is completed; the **×** only hides it for the current
session.

**Tips**

- **My queue** answers "where did my queue get stuck": everything stopped in
  Triage is a different problem from everything stopped in In Test, and the total
  alone does not tell you that.
- **Manage widgets**, in the top right corner, switches the optional blocks on and
  off (recent, stickies, links).
- The sidebar has two sections: **Workspace** (views that cut across all
  systems) and **Projects** (the list of systems). The **More** item reveals the
  rest of the menu.

\newpage

# Systems (projects)

![List of systems](img/04-projetos.png)

Each Quality product is a system. The list shows all of them, with the ones you
follow marked. Click the name to enter; click the star to pin it to the
favorites in the sidebar.

**Tips**

- A system only appears in your sidebar if you are a member of it. Ask an
  administrator for access in **Settings → Members**.
- Discontinued systems stay online for reference (e.g. *DMS
  (discontinued)*). The whole SAC history was migrated, so old tickets are
  still searchable.

![Archived systems](img/16-projetos-arquivados.png)

\newpage

# Opening a ticket

The **New ticket** button (sidebar) and **Add work item** (top of the
listing) open the same window.

![New ticket window](img/70-modal-novo-chamado.png)

From top to bottom:

1. **System**: which product the ticket goes into. It comes filled in with the
   system you are in.
2. **Title**: a short phrase that identifies the problem. It is what everyone
   reads in the listing, so prefer "Annex 14 does not generate in the balance
   sheet" over "error".
3. **Description**: the full report. It accepts formatting and attachments (below).
4. **Properties**: the row of buttons: State, Priority, Assignees,
   Labels, Start date, Due date, Cycle, Modules, Parent ticket and
   Entity. All are optional and can be filled in later.
5. **Create more**: leave it on for the window to stay open after
   saving, useful when registering several tickets in a row.

> **The label defines the due date.** When you choose *Fix* or *Improvement*, the
> due date is filled in automatically according to the [SLA](#sla--due-dates),
> as long as you have not already entered a date by hand.

## The text editor

The description and the comments use the same editor.

![Description editor](img/71-editor-texto.png)

The toolbar offers **bold**, *italic*, underline, strikethrough, alignment,
numbered list, bulleted list, quote, table, code block and image.

What saves the most time:

- **Paste an image directly** (`Ctrl + V`): a screenshot of the error screen goes
  into the description without having to save a file first.
- **Drag and drop** a file onto the editor to attach it.
- **Paste a video link** to insert the embedded video.
- **`/`** opens the block menu (heading, list, code, table…).
- **`@`** mentions a person, who receives a notification.
- **Markdown works**: `**bold**`, `- ` for a list, `1. ` for a numbered
  list, triple backtick for a code block.

For **large files** (spreadsheets, databases, logs), prefer the **Attach** button
on the ticket screen: the attachment is listed separately and is easier to find later.

\newpage

# Tickets of a system

This is the screen where the day goes by. It has **five layouts** for the same data;
choose the one that answers your question. The five icons at the top switch between them.

## List

![Tickets as a list](img/20-chamados-lista.png)

The densest layout: one row per ticket, with state, due date, assignees,
entity and label **editable right in the row**; you do not need to open the
ticket to change the priority or the assignee.

By default it comes **grouped by state**, with the count next to each heading. The
grouping is changed in **Display**.

Each ticket has two identifiers:

- **CONTAB-130**: the Avião code (system abbreviation + sequential number).
- **#710-2026**: the ticket number in the **old SAC**, preserved in the migration.
  Use it when the client quotes the old number.

## Board (kanban)

![Kanban board](img/24-kanban.png)

One column per state, with the count next to the name. Drag the card to
move the ticket; if your role does not allow that transition, the system refuses
and explains why.

Notice: the cards in **Triage** have no assignee avatar, and all those in
**Under Review** do. It is the workflow rule showing on screen.

> **Everyone sees everything.** Before, each department only saw the states that
> concerned it (IT did not see Triage). That is over: anyone who takes part in the
> system sees all the states. To work only on what interests you, use the filters.

## Calendar

![Calendar](img/28-calendario.png)

Distributes the tickets by due date. Useful to see a pile-up of due dates
in a week and redistribute before it blows up.

## Spreadsheet

![Spreadsheet](img/29-planilha.png)

One column per property, like a table. It is the right layout to check
many fields at once and to export.

## Timeline

![Timeline](img/24b-gantt.png)

Shows the duration of each ticket between the start date and the due date.

**Tips**

- The chosen layout is **saved per system**: kanban in Contabilidade and list
  in Siart, and Avião remembers.
- **Display** controls grouping, ordering and which properties appear.
- The printer icon prints what is on screen, with the filter applied.

\newpage

# Filtering

## Only what is mine

!["My work items" toggle on](img/21b-meus-chamados.png)

The first two buttons of the bar are toggles:

| Button | Shows |
|---|---|
| **My work items** | What is **assigned to you**: what you have to resolve. |
| **Opened by me** | What **you opened**, whoever has it now. |

When on, the button turns blue with a dot next to it; when off it goes back to gray. They
exist on **all listing screens** (system tickets, cycle, module,
saved views, global views and archived) in any layout and also
on mobile, where they show only the icon.

!["Opened by me" filter applied](img/21c-abertos-por-mim.png)

The two answer different questions, which is why they are separate: Quality
and Support open many tickets that then stay with someone else.

> **My ticket is what I have to resolve.** The assignee is whoever has the
> ticket now: if you are in IT and pulled the card to In Development, it is
> yours. Having commented on a ticket does not make it yours; to follow it without being the
> assignee, use subscription (the bell in the ticket detail).

## The filter bar

![Filter bar](img/21-filtros.png)

Click the funnel to build a filter. Choose the **field** (State, State group,
Assignees, Priority, Mentions, Label, Entity, Cycle, Module,
Start date, Target date, Created on), then the **operator** and the **value**.

| Operator | Meaning |
|---|---|
| **is** | Matches the value exactly. |
| **is one of** | Matches any value in the list. |
| **between** | For dates: within the range, edges included. |

## Templates by department

![Filter templates](img/22-filtros-modelos.png)

The **Templates** button applies, in one click, the typical cut of each department:

| Template | Shows |
|---|---|
| **Triage** | Quality tickets that still have no assignee |
| **IT** | To Do, In Development and In Test |
| **Quality** | Triage, Under Review and In Test |
| **Support** | Triage and the tickets the department follows |
| **In progress** | Everything that has already started |
| **Completed** | Tickets already finished |

![Template applied](img/23-filtro-aplicado.png)

The difference between a template and a toggle matters:

- the **template** replaces the whole filter;
- the **toggles** only add you, preserving the rest.

Apply your department's template and turn on **My work items** to keep only your
part of that cut. Turning it off gives the department filter back intact.

\newpage

# A ticket inside

![Ticket detail](img/34-chamado-detalhe.png)

The screen has three areas:

1. **Center**: title, description and the activity timeline (comments and
   changes).
2. **Right (Properties)**: State, Assignees, Priority, Start date,
   Due date, Modules, Cycle, Parent ticket, Labels, Entity
   and Time log.
3. **Action bar**: Add sub-ticket, Add relation, Add link,
   Attach.

![Ticket with urgent priority](img/34b-chamado-urgente.png)

**Tips**

- A **sub-ticket** splits a large piece of work; a **relation** links independent
  tickets (duplicate, blocks, related to).
- Comments accept formatting, pasted images and files. Use `@` to
  mention someone.
- Comments can be **edited and deleted**; when edited, *(edited)* appears
  with the version history.
- The **description** can be corrected by anyone with permission to
  edit, including on a ticket opened by someone else. Every change leaves a trace:
  below the description, *Last edited by…* opens the version history, where you can
  see how the text was before and **restore** a version. The change also
  enters the ticket's activity timeline.
- The whole SAC history was migrated. **The first post of the old ticket became
  the description**, and the others became comments with the original date, which is why it is
  common to see "commented about 18 years ago".
- **Time log** records the hours worked.
- The **…** menu brings **Archive**, which removes the ticket from the listings without deleting it.

## Archived

![Archived tickets](img/30c-arquivados.png)

An archived ticket disappears from the normal listing and stays here, from where it can be
restored. Archiving requires the same permission as editing.

\newpage

# Requests

Everything that comes from outside (client, support, WhatsApp) enters as a
**request** and waits for triage.

## Global view

![Global requests](img/06-solicitacoes.png)

The tabs separate by status: **Pending**, **Declined**, **Snoozed**, **Accepted**
and **Duplicate**. The left column filters by system; *All projects*
shows the whole queue.

## Requests of a system

![System requests](img/27-triagem-projeto.png)

The same, restricted to the open system.

## Opening a request

![New request window](img/72-modal-nova-solicitacao.png)

The form is shorter than the ticket one on purpose: whoever opens the request
is usually whoever serves the client, and the detail comes in triage.

**Tips**

- **Accept** turns the request into a ticket and puts it in Triage.
  **Decline** and **Duplicate** close it without creating a ticket; justify in the
  comment, because the requester receives the answer.
- A request handled on the spot (without becoming a ticket) can be marked as
  **handled**.

\newpage

# Technical visits

The visits module keeps the record of field trips: who went, when, to which
entity, what was done and what remained pending.

![List of technical visits](img/07-visitas.png)

The listing shows number, entity, municipality, period, responsible technician and
status. The whole SAC visit history was migrated: 861 records.

## A visit inside

![Visit detail](img/07b-visita-detalhe.png)

A visit gathers:

| Field | What it is for |
|---|---|
| **Number** | Visit identifier, inherited from the SAC when migrated. |
| **Entity** | The visited client. It comes from the first contact listed. |
| **Municipality** | Where the visit took place. |
| **Period** | Scheduled and executed dates. |
| **Responsible technician** | Who went into the field (there may be a second technician). |
| **Attendees** | Who received the technician. Chosen among the entity's [Contacts](#contacts), with on-the-spot registration for those who do not exist yet. |
| **Systems** | Which products were handled in the visit. |
| **Summary and conclusion** | The account of what was done and the outcome. |
| **Reasons** | Classification of why the visit happened. |
| **Status** | Scheduled, executed or cancelled. |

**Tips**

- A visit can be **linked to tickets**: the visit report and the
  ticket history start referencing each other, which avoids explaining the same
  thing twice.
- The screen **prints** with the configured logo; it is the report that stays with the
  client. See [Printing](#printing).
- The visit records **separate scheduled and executed dates**. Filling in both
  is what allows measuring schedule delay later.

\newpage

# Contacts

The **Contacts** menu keeps the flesh-and-blood people inside each client: the
mayor, the secretary, the city hall's IT technician, the system user.
Before, they were retyped at every visit, with no phone and no e-mail; now they are
records, with history. The 2,433 contacts (responsáveis) from the SAC were migrated.

The menu sits at the same level as Support and **is open to everyone**: the
record is born when a support conversation is closed or in the middle of a visit, made
by whoever is in the field.

The listing has search by **name, e-mail or phone** and filters by **entity**,
**type** (the person's role in the organization) and **status** (active, inactive or
both). Each row allows editing and deactivating. Deactivating does not delete: the contact leaves
the choice lists but stays in the history of the visits where it appears.

**Where else they appear**

- On the **Entities** screen (Settings → Entities), when editing an entity,
  the list of its contacts is right there, with registration and editing in place.
- In the **technical visit**, in the Attendees field, including with the
  *Register contact* button for whoever received the technician and does not exist in the system yet.

**Tip**: the contacts migrated from the SAC as loose text remain visible in the
visit, on a line of their own. They cannot be reconstituted into people, so they
coexist with the chosen attendees.

\newpage

# Cycles and modules

## Cycles

![Cycles](img/25-ciclos.png)

A cycle is a time window with a start and an end. It answers "what goes into this
week/fortnight" and measures what actually shipped.

## Modules

![Modules](img/26-modulos.png)

A module groups tickets by theme, with no due date. E.g. "Annual closing",
"e-Sfinge", "Attachment migration".

> A cycle is **when**; a module is **about what**. A ticket can be in one
> cycle and in several modules at the same time.

\newpage

# Global views and saved views

## Global view

![Global views](img/05-visoes-globais.png)

Crosses **all systems** at once: "everything assigned to me", "everything due
this week", "everything for an entity".

## Saved views

![System views](img/30b-visualizacoes.png)

A combination of filters saved with a name, inside a system. It is for
cuts the team always consults.

\newpage

# Analytics

## Overview

![Analytics: overview](img/08-analytics.png)

The cards at the top sum up the workspace: users, administrators,
members, guests, systems, tickets, cycles and requests.

The **Project insights** radar compares the **10 systems with the most tickets**;
with more than a hundred systems, the full chart would be unreadable. The
list beside it shows the exact numbers. On the right, **Active projects** shows the
completion percentage of each system.

## Tickets tab

![Analytics: tickets](img/08b-analytics-chamados.png)

- **Counters by state group**: total, started, in backlog, not started
  and completed.
- **Created vs Resolved**: the historical series. Where the created line rises above
  the resolved one, the queue grew.
- **Custom insights**: you choose the axis (State, State group,
  Priority, Label, Assignee, Cycle, Module, dates) and the metric.

The **All systems** selector, at the top, restricts everything to a subset, and the
printer icon generates the report with the charts as they are on screen.

\newpage

# Reports

![Reports](img/13-relatorios.png)

Management reports built on the same data, ready to print and
send.

\newpage

# Support (chat and WhatsApp)

The support module connects WhatsApp (through Z-API) and a chat widget for
the website. Each conversation receives a **protocol** and can become a ticket.

## The agent screen

![Support](img/12-atendimento.png)

The left column lists the conversations split into four tabs:

| Tab | What it is |
|---|---|
| **Active** | Already with an agent. |
| **Queued** | The client chose the subject and is waiting for service. |
| **Bot** | The robot is still talking (name, menu). |
| **Closed** | History. The conversations migrated from the SAC are here. |

## An open conversation

![Open conversation](img/12b-atendimento-conversa.png)

The history is in the center. The client's messages appear on the left, those of the
robot and the agent on the right. Notice the bot's complete flow: greeting →
name confirmation → subject menu → routing to the queue.

At the top: channel (WhatsApp), protocol, status, **Link** (to send to the
client), the request selector (turn into a ticket), **Transfer** and
**Close**.

On the right, the client panel: phone, channel, protocol, status and quick
actions.

At the bottom, the reply box, with **attachment** (paperclip) and **audio** (microphone).
`Enter` sends; `Shift + Enter` breaks the line.

## Support dashboard

![Support dashboard](img/12c-atendimento-painel.png)

Support numbers: volume per period, waiting time and distribution by
agent.

**Tips**

- Messages can be **edited and deleted** by both sides; the change is
  propagated to the client's WhatsApp.
- The old system's history was migrated in full, including attachments.

\newpage

# Configuring support

The support settings are **inside the Support screen itself**,
in the menu beside the title. There are six tabs.

## Messages

![Automatic messages](img/46a-chat-mensagens.png)

The texts the robot sends. It is worth reviewing all of them before switching the channel on:

| Message | When it appears |
|---|---|
| **Initial message** | The client's first contact. |
| **Menu header** | Before listing the options. |
| **Ask name** | When the contact has no registered name yet. |
| **Confirm contact** | When it already has one; use `{name}` to insert the name. |
| **No agents** | Outside business hours or with nobody available. |
| **10-minute inactivity** | A nudge when the client goes silent. |
| **Closing due to inactivity** | Automatic closing; use `{protocol}`. |
| **Closing** | When the agent closes; use `{protocol}`. |

## Menu

![Bot menu](img/46b-chat-menu.png)

The options the client chooses by typing a number. Each row has:

- **Key**: the number the client types (1, 2, 3…). **Without a key the option does not
  work**: the robot answers "invalid option" to any reply.
- **Label**: the text shown.
- **Action** and **Queue**: where the conversation goes when that option is chosen.

## Queues

![Support queues](img/46c-chat-filas.png)

One queue per subject (Accounting, Payroll, Technical Support…), with
the agents of each one. The conversation enters the queue chosen in the menu and is
distributed among whoever is available.

## Flows

![Conversation flows](img/46d-chat-fluxos.png)

Sequences of questions for cases that always ask for the same data before
reaching the agent.

## Hours

![Business hours](img/46e-chat-horarios.png)

Support hours and breaks. Outside them, the robot answers with the
"no agents" message instead of leaving the client waiting.

## WhatsApp (Z-API)

![WhatsApp connection](img/46f-chat-whatsapp.png)

The Z-API instance credentials: identifier, token, client token and URL.
The **active** switch is what turns on message intake; with it off
the system accepts the webhook and does nothing.

> The **Settings → Support (Chat)** screen is something else: it only switches the
> plugin on and stores the addresses of the chat service.

![Support plugin settings](img/46-config-chat.png)

\newpage

# Notifications, drafts, stickies and pages

## Notifications

![Notifications](img/09-notificacoes.png)

Mentions, assignments and changes on the tickets you follow. It updates in
real time, without reloading the page.

## Drafts

![Drafts](img/10-rascunhos.png)

Tickets started and not published. Only you see them.

## Stickies

![Stickies](img/11-notas.png)

A personal board of reminders.

## Pages

![System pages](img/30-paginas.png)

Living documentation inside the system: procedures, test scripts, technical
decisions. They stay inside the system they belong to.

\newpage

# System settings

Opened at **Settings → Systems → (system name)**.

![General system settings](img/31-config-projeto.png)

Name, identifier (the abbreviation that prefixes the tickets), description, cover and
enabled features.

## Members

![System members](img/33-config-membros-projeto.png)

Who takes part and with which role. The role defined here applies **within this
system**.

## States

![Workflow states](img/32-config-etapas.png)

The board columns. Each state belongs to a **group**: Backlog, Not
started, In progress, Completed or Cancelled. It is the group, not the name of the
state, that the system uses to calculate indicators and movement permissions;
that is why creating a new state requires choosing which group it belongs to.

> **Triage does not appear on this screen.** It is the entry state and the system
> itself manages it, together with the requests; it cannot be renamed
> or removed.

## Labels

![Labels](img/32b-config-etiquetas.png)

The system labels. They are what define the automatic due date; see
[SLA](#sla--due-dates).

## Estimates

![Estimates](img/32c-config-estimativas.png)

Effort scales for tickets.

## Automations

![Automations](img/32d-config-automacoes.png)

Automatic rules, such as archiving a ticket completed a long time ago.

## Features

![System features](img/32e-config-funcionalidades.png)

Switches cycles, modules, views, pages and requests on and off per
system. A system that does not use cycles gets a cleaner screen.

\newpage

# Workspace settings

![General settings](img/40-config-geral.png)

Name, identifier and cover of the workspace.

## Members

![Members](img/41-config-membros.png)

All users and their roles. This is where new people are invited and passwords
are reset.

## Roles and permissions

![Roles and permissions](img/42-config-funcoes.png)

The heart of access control. On the left, the roles in order of hierarchy;
the number in the little square is the **level**, and below the name appears how many
permissions the role has.

On the right, the **permissions grouped by subject**: Tickets, Assignees and
states, Comments, Attachments, Requests, Work organization and
System administration. Each block shows the counter (`3/6`) and a **Select all**
shortcut.

Below come the **allowed state transitions**: from where to where the role
can move a ticket. With no row, it moves nothing by table; whoever
needs full access receives the *Move to any state* permission.

The system roles are:

| Role | Level | Function |
|---|---|---|
| **Viewer** | 5 | Read only |
| **Support** | 6 | Opens requests and comments; does not create or edit tickets |
| **Quality** | 8 | Takes tickets out of Triage, analyzes and tests |
| **IT** | 12 | Develops: To Do → In Development → In Test |
| **Member** | 15 | General participation |
| **Project Manager** | 18 | Moves freely between states |
| **Administrator** | 20 | Everything |

> **Visibility ≠ movement.** Every participant of the system **sees** all the
> tickets in any state. What the role controls is what they can **move**.

## Entities

![Entities](img/43-config-entidades.png)

The client registry (269 entities migrated from the SAC). The entity appears on
each ticket and is one of the most used filters: "everything the City Hall of X opened".

## SLA / Due dates {#sla--due-dates}

![SLA and due dates](img/47-config-sla.png)

The due date is calculated in two parts:

1. **Due date by label**: each label defines a base due date in elapsed
   hours. In the example: *Fix* = 16 h, *Improvement* = 96 h (4 days),
   *Project* = no due date.
2. **Adjustment by priority**: adds or subtracts hours from the base. In the example:
   Urgent −8 h, High −4 h, Low +8 h.

When a label with a due date is applied, the due date is filled in
automatically **if there is not one yet**. A date entered by hand is never
overwritten.

## Printing

![Print settings](img/45-config-impressao.png)

Defines the logo, the header text, the footer text and whether the generation
date/time appears. It applies to **everything** the system prints: tickets, listings,
requests, cycles, modules, technical visits and reports. The preview shows the
result before saving.

> Upload the logo as PNG or SVG with a transparent background, minimum height 96 px.

## Audit (LGPD)

![Audit trail](img/44-config-auditoria.png)

A record of who accessed, changed, printed or exported data. Each row shows
date and time, user, **source IP**, action and the affected record; changes
keep the before and the after.

Filter by action, record type, e-mail and period, and export as **CSV**; the
export itself is also recorded.

> **Data subject right (art. 18 of the LGPD).** Any user can consult their
> **own** accesses, even without being an administrator. The trail of other people is
> restricted to administrators.

## Storage

![Storage](img/48-config-armazenamento.png)

Where the attachments are kept (local disk or S3).

## Exports

![Exports](img/49-config-exportacoes.png)

Bulk export of tickets, per system.

## Webhooks

![Webhooks](img/50-config-webhooks.png)

Fires HTTP calls to external systems when something happens (ticket
created, comment, state change).

## AI providers

![AI providers](img/50b-config-ia.png)

Credentials of the assistant behind the *Improve with AI* button in the description and
the comments. With no provider registered here, the button falls back to Avião's own
requirements-gathering AI, when it is configured.

## Custom integrations

![Custom integrations](img/50c-config-integracoes.png)

Integrations written specifically for the workspace.

## Systems

![Workspace systems](img/50d-config-sistemas.png)

The list of systems with a shortcut to the settings of each one.

\newpage

# Plugins and widgets

![Plugin store](img/14-plugins.png)

Avião accepts extensions: integrations, board themes, importers, recurring
tickets. Installed by administrators, they can contribute their own screens
in the sidebar.

![Widgets for developers](img/15-widgets-dev.png)

The widgets page documents the permissions a widget can ask for and how to
publish it.

\newpage

# Your profile

![Profile](img/51-perfil.png)

Display name, avatar and **time zone**; the latter changes how dates
appear to you, which matters for those who serve clients in other states.

## Security

![Security](img/51b-perfil-seguranca.png)

Password change.

## Notifications

![Notification preferences](img/51c-perfil-notificacoes.png)

What you want to receive and through which channel.

## Preferences

![Preferences](img/51d-perfil-preferencias.png)

Theme (light/dark) and language.

## API tokens

![API tokens](img/51e-perfil-tokens.png)

To integrate Avião with other systems. Set an expiry date whenever
possible: a token with no expiry is a password that never expires.

\newpage

# God-mode: the instance panel

God-mode is the administration of the **installation**, not of the day-to-day. It is at
`http://10.1.2.12/god-mode` and only opens for instance administrators.

![God-mode sign-in](img/59-god-login.png)

It has its **own login**: the application session is not automatically valid there.

## General

![God-mode: general](img/60-god-geral.png)

Instance name, administrator e-mail, installation ID and the telemetry
switch.

## Workspaces

![God-mode: workspaces](img/61-god-workspaces.png)

All the workspaces of the installation. A new one is created here.

## E-mail (SMTP)

![God-mode: e-mail](img/62-god-email.png)

The e-mail server that sends invitations, password resets and notifications.
**Without SMTP configured, invitations and "forgot my password" do not go out**, and the system
does not warn anywhere else.

## Authentication

![God-mode: authentication](img/63-god-autenticacao.png)

The ways to sign in: e-mail and password, e-mail code, Google, GitHub, GitLab and
Gitea. This is where it is decided whether someone can create an account on their own.

## Artificial intelligence

![God-mode: AI](img/64-god-ia.png)

The OpenAI key used by the AI features.

## Images

![God-mode: images](img/65-god-imagens.png)

Enables the cover image library used in projects and workspaces.

\newpage

# Shortcuts and tricks

## Global search

The **Search commands…** box at the top (or `Ctrl/⌘ + K`) searches everything:

- part of a ticket **title**;
- the **Avião code** (`CONTAB-102`);
- the **old SAC number**, however you remember it: `1234-2026`, `#1234-2026`,
  `1234/2026`, `1234 2026` or `12342026`;
- words that appear in the **description** or in the **comments**;
- requests, and it also navigates straight to screens.

## Keyboard

| Shortcut | Action |
|---|---|
| `Ctrl/⌘ + K` | Global search and command palette |
| `Enter` | Advances on the sign-in screen; sends in the chat |
| `Shift + Enter` | Line break in the chat |
| `Ctrl/⌘ + V` | Pastes an image directly into the description or comment |
| `/` | Block menu inside the editor |
| `@` | Mentions someone |
| `Esc` | Closes menus, filters and windows |

The **?** menu → *Keyboard shortcuts* lists the complete set.

## Day to day

- **Edit from the list.** State, priority, assignee, due date and entity are
  editable right in the row or on the kanban card.
- **Templates instead of memorizing filters.** One click on *Templates* gives you the cut
  for your department; the toggles take other people's work out of it.
- **The old number is still valid.** Use it to talk to people who still think
  in SAC numbers.
- **Print with the filter applied.** Printing respects what is on screen.
- **Paste the screenshot directly.** Do not save the file first: `Ctrl + V` inside the
  description does it.
- **Real time.** Tickets, comments, requests and conversations update
  on their own.
- **You are audited, and that protects you.** Viewing, editing, printing and
  exporting are recorded with the IP.

\newpage

# Frequently asked questions

**I do not see a system in the sidebar.**
You are not a member of it. Ask for access in *Settings → Members*.

**I cannot drag the ticket to another column.**
Movement depends on your role. Check in *Settings → Roles* which
transitions your role allows.

**The listing is empty.**
Almost always it is an active filter. Check whether **My work items** or **Opened by me**
are on (they turn blue) and clear the filter bar.

**A ticket is in Triage but someone is already handling it.**
Triage means "no Quality assignee". Join as the assignee and it
leaves the queue; removing the assignee sends the ticket back to Triage.

**An old ticket has no assignee.**
The SAC did not always record who had the ticket, and people who left the company
were not migrated. Tickets that were with the client or with the representative
also arrived without an assignee.

**Where are the old SAC tickets?**
All of them migrated: 50,966 tickets, 191,836 comments, 861 visits, 65,721 attachments
and 104,657 chat conversations. Look for the old number in the global search.

**Why does a comment say "about 18 years ago"?**
Because it is the original SAC date. The migration preserved the dates.

**The client sent a WhatsApp message and nothing happened.**
Check the **active** switch in *Support → settings menu → WhatsApp
(Z-API)*. When off, the system accepts the message and discards it.

**The robot answers "invalid option" to everything.**
The menu options have no **key**. Each one needs the number the client
types.

**Invitations and "forgot my password" do not arrive.**
SMTP is not configured in *god-mode → E-mail*.

**The god-mode screen opens blank.**
The panel was published without the base path. Talk to whoever does the deploy: the admin
build needs `VITE_ADMIN_BASE_PATH=/god-mode`.

**I need to prove who accessed a client's data.**
*Settings → Audit (LGPD)*. Filter by period and record and export the CSV.

**How do I put the company logo on the printouts?**
*Settings → Printing*. It applies to all the documents of the system.
