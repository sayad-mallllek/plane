/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { TEntityContact } from "@plane/types";

/** Message of the error returned by the API (`{ detail }`), with fallback text. */
export function mensagemDeErro(erro: unknown, reserva: string): string {
  const detail = (erro as { detail?: unknown } | null)?.detail;
  return typeof detail === "string" && detail ? detail : reserva;
}

/** Contact support line: role, phone and email, without blanks. */
export function descricaoDoContato(contact: TEntityContact): string {
  return [contact.type_name, contact.phone, contact.email].filter(Boolean).join(" · ");
}

/** `1980-05-01T00:00:00Z` and `1980-05-01` become `1980-05-01` (value of `<input type="date">`). */
export function toCampoDeData(valor?: string | null): string {
  return valor ? valor.slice(0, 10) : "";
}

/**
 * Brazilian phone, with or without country code.
 *
 * The service desk stored the field as free text and received everything — including
 * `9999999999`. Here the number is the key the chat uses to recognize who
 * is on the other side of WhatsApp: wrong, and the client becomes an
 * unknown on every conversation. That is why the field is now masked
 * while typing and checked before saving.
 */
const DDI_BR = "55";

export function onlyDigitos(valor: string): string {
  return (valor ?? "").replace(/\D/g, "");
}

/** Strips the leading 55 when what remains is still a plausible national number. */
function withoutDdi(digitos: string): string {
  const cortado = digitos.startsWith(DDI_BR) ? digitos.slice(2) : digitos;
  return cortado.length === 10 || cortado.length === 11 ? cortado : digitos;
}

/** `67999990000` → `(67) 99999-0000`; `6733210000` → `(67) 3321-0000`. */
export function formatTelefone(valor: string): string {
  const d = withoutDdi(onlyDigitos(valor)).slice(0, 11);
  if (d.length <= 2) return d;
  const ddd = `(${d.slice(0, 2)}) `;
  if (d.length <= 6) return ddd + d.slice(2);
  // With 11 digits the ninth goes in the first block: (67) 99999-0000.
  const corte = d.length > 10 ? 7 : 6;
  return `${ddd}${d.slice(2, corte)}-${d.slice(corte)}`;
}

/** Empty is valid: the phone is optional. */
export function telefoneInvalido(valor: string): string | null {
  const d = onlyDigitos(valor);
  if (!d) return null;
  const nacional = withoutDdi(d);
  if (nacional.length !== 10 && nacional.length !== 11) return "Phone must have 10 or 11 digits, with area code.";
  if (nacional.length === 11 && nacional[2] !== "9")
    return "A mobile number with 11 digits must start with 9 after the area code.";
  if (nacional[0] === "0") return "Invalid area code.";
  return null;
}
