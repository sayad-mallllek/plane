/**
 * Entity, system and requester set DURING the conversation (before, only at
 * closing). Legacy: `popChatAt_defineentsis*.php` and
 * `popChatAt_defineresp.php`. Here only the body reading: absent field does not
 * change, empty or null clears, invalid id comes back on the field.
 */

import { asCorpo, erro, finish, isBlank, isUuid, type CampoComErro, type Resultado } from "@/ligacoes/payload";

export type MudancaDoCadastro = {
  entityId?: string | null;
  projectId?: string | null;
  entityContactId?: string | null;
};

const CAMPOS: Array<[campo: string, chave: keyof MudancaDoCadastro, mensagem: string]> = [
  ["entity_id", "entityId", "Invalid entity."],
  ["project_id", "projectId", "Invalid system."],
  ["entity_contact_id", "entityContactId", "Invalid requester."],
];

export function parseCadastro(body: unknown): Resultado<MudancaDoCadastro> {
  const corpo = asCorpo(body);
  const presentes = CAMPOS.filter(([campo]) => corpo[campo] !== undefined);
  const errors: CampoComErro[] = presentes
    .filter(([campo]) => !isBlank(corpo[campo]) && !isUuid(corpo[campo]))
    .map(([campo, , mensagem]) => erro(campo, mensagem));
  return finish(
    errors,
    () =>
      Object.fromEntries(
        presentes.map(([campo, chave]) => [chave, isBlank(corpo[campo]) ? null : String(corpo[campo])])
      ) as MudancaDoCadastro
  );
}
