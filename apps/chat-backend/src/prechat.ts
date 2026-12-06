/**
 * Contact the client enters in the website pre-chat: email and phone.
 *
 * They are required because the agent uses them to register or find the
 * client's Responsável (contact); without them the record started from scratch. The phone is
 * stored as the WhatsApp one (digits only, with country code): that is the format
 * `entity_contacts.phone_digits` and the client history compare.
 *
 * Pure: does not read the database.
 */

import { erro, finish, isBlank, type CampoComErro, type Resultado } from "@/ligacoes/payload";
import { telefoneWithDdi } from "@/responsaveis";

export type ContatoDoPrechat = { email: string; phone: string };

/** Same expression as api-ts (`@utils/email-valido`): rejects only what is clearly not an address. */
const EMAIL = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/;
/** Country code + area code + number: 12 or 13 digits in Brazil; up to 15 by the international rule. */
const DIGITOS_DO_TELEFONE = { min: 12, max: 15 };
const LIMITE_DO_EMAIL = 254;

const readEmail = (valor: unknown) => String(valor).trim().toLowerCase().slice(0, LIMITE_DO_EMAIL);

const isTelefoneValido = (digitos: string) =>
  digitos.length >= DIGITOS_DO_TELEFONE.min && digitos.length <= DIGITOS_DO_TELEFONE.max;

function findErroDoEmail(valor: unknown): CampoComErro | null {
  if (isBlank(valor)) return erro("email", "Enter the email.");
  return EMAIL.test(readEmail(valor)) ? null : erro("email", "Invalid email.");
}

function findErroDoTelefone(valor: unknown): CampoComErro | null {
  if (isBlank(valor)) return erro("phone", "Enter the phone.");
  return isTelefoneValido(telefoneWithDdi(String(valor))) ? null : erro("phone", "Invalid phone. Include the area code.");
}

export function parseContatoDoPrechat(corpo: { email?: unknown; phone?: unknown }): Resultado<ContatoDoPrechat> {
  const errors = [findErroDoEmail(corpo.email), findErroDoTelefone(corpo.phone)].filter(
    (e): e is CampoComErro => e !== null
  );
  return finish(errors, () => ({ email: readEmail(corpo.email), phone: telefoneWithDdi(String(corpo.phone)) }));
}
