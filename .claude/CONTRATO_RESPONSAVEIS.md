# Contract: Contacts (the people inside the client)

> **Name in the interface: "Contacts".** In the service desk they were "responsáveis" (responsible
> people) and that is still what the team calls them, but on screen the term is Contacts, which
> describes what they are better. Routes (`entity-contacts/`), models (`EntityContact`) and the
> `contact_ids` field were born with that name; only the visible texts needed to be aligned.

Fixed by the coordinator so that backend, web, mobile and chat can be written in parallel.
**Whoever implements the backend follows this to the letter**; consumers can code against this
document before the route exists.

## Model

Already in the schema (migration `20260811090000_responsaveis_estimate_rich_filters`):
`EntityContact` (`entity_contacts`), `EntityContactType` (`entity_contact_types`)
and `TechnicalVisitContact` (`technical_visit_contacts`).

The service desk data already comes in through `apps/api-ts/scripts/migrate-sac-responsaveis.ts`
(2,433 contacts, 9 types; see `.claude/MIGRACAO_LEGADO.md`). One caveat for whoever writes the
route: in imported records `photo` holds the **legacy relative path** (`2025/11/foto_10.jpg`), not
a URL, since the binary is still on the old intranet's filesystem.

## Routes

All under `/api/v1/workspaces/:slug/`, authenticated, following the pattern of the other
modules (`entity/index.ts` is the closest neighbour; copy its style).

| Method | Path | Notes |
|---|---|---|
| GET | `entity-contacts/` | filters `entity_id`, `type_id`, `is_active`, `search`, `has_phone` |
| POST | `entity-contacts/` | |
| GET | `entity-contacts/:contact_id/` | |
| PATCH | `entity-contacts/:contact_id/` | |
| DELETE | `entity-contacts/:contact_id/` | soft delete (`deletedAt`) |
| GET | `entities/:entity_id/contacts/` | shortcut; same shape as the list |
| GET | `entity-contact-types/` | |
| POST | `entity-contact-types/` | |
| PATCH | `entity-contact-types/:type_id/` | |
| DELETE | `entity-contact-types/:type_id/` | |

`GET entity-contacts/` returns a **plain array** when `per_page`/`cursor` are absent,
and a paginated envelope when present, like the entities module. `search` matches
name, email and phone (digits only).

## Body (always snake_case)

```jsonc
{
  "id": "uuid",
  "entity_id": "uuid | null",
  "entity_name": "Prefeitura de X | null",   // read convenience
  "type_id": "uuid | null",
  "type_name": "Secretário (a) | null",
  "is_system_user": false,                    // comes from the type
  "user_id": "uuid | null",
  "name": "Fulano de Tal",
  "email": "fulano@x.gov.br | null",
  "phone": "(67) 99999-0000 | null",
  "phone_digits": "5567999990000 | null",     // derived on the server, never from the client
  "photo": "url | null",
  "birth_date": "1980-05-01 | null",          // ISO, date only
  "is_active": true,
  "receive_messages": true,
  "notes": "text | null",
  "created_at": "...", "updated_at": "..."
}
```

Accepted on POST/PATCH: `entity_id`, `type_id`, `user_id`, `name` (required),
`email`, `phone`, `photo`, `birth_date`, `is_active`, `receive_messages`, `notes`.
`phone_digits` is **computed**: it strips everything that is not a digit and prefixes `55` when
the number has 10 or 11 digits (Brazilian format without the country code).

## Technical visit

`POST`/`PATCH technical-visits/` now accept `contact_ids: string[]`.
The response gains `contact_records: EntityContact[]`. The text field `contacts`
still exists and is still returned: it is what came from the service desk and cannot be
reconstituted into people; do not remove or overwrite it.

## Permissions

Visible to everyone: it is its own menu, at the same level as Service, with no
role gating. Read: any workspace member. Create/edit/delete: any
member as well, since the record is created when a service is closed and during the technical
visit, done by people in the field.

## LGPD audit trail (mandatory)

A contact is a third party's personal data: name, email, phone, date of
birth and photo of public servants. **Every route in this module writes an
audit entry** with `recordAudit` (`apps/api-ts/src/utils/audit.ts`), following the same
pattern as the modules that already do it, including **reads** of the list and
the detail, not only writes. Without it, it cannot go to production.
