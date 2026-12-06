/**
 * Contacts (who received the team) of a technical visit — in the registry they
 * are called Contacts; "visit contact" is the role they play in the visit.
 *
 * The real link is records of the entity Contacts registry:
 * the visit sends `contact_ids` and receives `contact_records`. The text field
 * `TechnicalVisit.contacts` still exists — it is what came from the service desk, loose names
 * that cannot be reconstituted into people — and that is why these helpers only
 * read it: nothing here rewrites that string.
 */
import { EntityContact, EntityContactDraft, TechnicalVisit } from "@/api";

/** A blank field is absence of data, not an empty string — the server stores null. */
export function normalizeContactDraft(draft: EntityContactDraft): EntityContactDraft {
  return {
    ...draft,
    name: draft.name.trim(),
    phone: draft.phone?.trim() || null,
    email: draft.email?.trim() || null,
  };
}

/** Breaks the service desk history text into readable lines. Display only. */
export function parseContacts(raw?: string | null): string[] {
  if (!raw) return [];
  return raw.split(",").map((name) => name.trim()).filter(Boolean);
}

/** Ids already linked to the visit — basis to add or remove a contact. */
export function contactIdsOf(visit?: TechnicalVisit | null): string[] {
  return (visit?.contact_records ?? []).map((c) => c.id);
}

/** Support line in the list: type, phone and email, without orphan separators. */
export function contactSubtitle(contact: EntityContact): string {
  return [contact.type_name, contact.phone, contact.email].filter(Boolean).join(" · ");
}

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Local search over the already loaded entity list. Phone matches by digits:
 * whoever types "(67) 99999-0000" must find the record stored with country code.
 */
export function matchesContact(contact: EntityContact, query: string): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  const text = [contact.name, contact.email, contact.type_name].filter(Boolean).join(" ").toLowerCase();
  if (text.includes(term)) return true;
  const digits = onlyDigits(term);
  if (!digits) return false;
  return [contact.phone_digits, contact.phone].some((p) => !!p && onlyDigits(p).includes(digits));
}
