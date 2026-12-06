/**
 * Rules for portal account administration, no database: reading the
 * form, temporary password and the choice between an email link and a temporary
 * password. Saving lives in `contas-admin.service.ts`.
 */

import { randomInt } from "crypto";
import type { FieldErrorItem } from "@utils/field-error";
import { normalizeEmail } from "@modules/portal/conta";
import { buildErrosDeCampo } from "@modules/portal/regras-do-cliente";

export const SENHA_MINIMA = 8;
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ContaPayload = {
  name?: string;
  email?: string;
  password?: string;
  entityId?: string | null;
  isActive?: boolean;
  projectIds?: string[];
};

type Corpo = Record<string, unknown>;

/** One reader per field: returns the value read or the field's error message. */
type Leitura = { valor: unknown } | { erro: string };

const LEITORES: Record<keyof ContaPayload, { campo: string; ler: (valor: unknown) => Leitura }> = {
  name: {
    campo: "name",
    ler: (valor) => {
      const nome = String(valor ?? "").trim();
      return nome ? { valor: nome } : { erro: "Enter the name." };
    },
  },
  email: {
    campo: "email",
    ler: (valor) => {
      const email = normalizeEmail(valor);
      return EMAIL_VALIDO.test(email) ? { valor: email } : { erro: "Enter a valid email." };
    },
  },
  password: {
    campo: "password",
    ler: (valor) => {
      const senha = String(valor ?? "");
      return senha.length >= SENHA_MINIMA
        ? { valor: senha }
        : { erro: `The password must be at least ${SENHA_MINIMA} characters.` };
    },
  },
  entityId: { campo: "entity_id", ler: (valor) => ({ valor: typeof valor === "string" && valor ? valor : null }) },
  isActive: { campo: "is_active", ler: (valor) => ({ valor: Boolean(valor) }) },
  projectIds: {
    campo: "project_ids",
    ler: (valor) =>
      Array.isArray(valor)
        ? { valor: valor.filter((id): id is string => typeof id === "string" && Boolean(id)) }
        : { erro: "Choose the systems from the list." },
  },
};

/** On creation these fields are required; on edit, they only apply if sent. */
const OBRIGATORIOS_NA_CRIACAO: ReadonlySet<keyof ContaPayload> = new Set(["name", "email", "password"]);

/** An empty password on edit means "do not change", not "short password". */
const isAusente = (chave: keyof ContaPayload, valor: unknown, criando: boolean) =>
  valor === undefined || (chave === "password" && !criando && !valor);

/**
 * Reads the account form. Errors come back with the field `path`, all at once.
 * `criando` requires name, email and password.
 */
export function readContaPayload(corpo: Corpo, criando: boolean): ContaPayload {
  const payload: Record<string, unknown> = {};
  const errors: FieldErrorItem[] = [];
  const chaves = Object.keys(LEITORES) as (keyof ContaPayload)[];
  for (const chave of chaves) {
    const { campo, ler } = LEITORES[chave];
    const bruto = corpo[campo];
    const obrigatorio = criando && OBRIGATORIOS_NA_CRIACAO.has(chave);
    if (isAusente(chave, bruto, criando) && !obrigatorio) continue;
    const leitura = ler(bruto);
    if ("erro" in leitura) errors.push({ path: campo, message: leitura.erro });
    if ("valor" in leitura) payload[chave] = leitura.valor;
  }
  if (errors.length) throw buildErrosDeCampo(errors);
  return withSistemasPadrao(payload as ContaPayload, criando);
}

/** A new account starts with no system enabled when the form did not send the list. */
const withSistemasPadrao = (payload: ContaPayload, criando: boolean): ContaPayload =>
  criando ? { entityId: null, projectIds: [], ...payload } : payload;

// ── Reset password ───────────────────────────────────────────────────────────

/** No 0/O, 1/l/I: the temporary password is often dictated over the phone. */
const ALFABETO = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
const TAMANHO_DA_PROVISORIA = 12;

export function buildSenhaProvisoria(): string {
  return Array.from({ length: TAMANHO_DA_PROVISORIA }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
}

export const MODOS_DE_REDEFINICAO = ["email", "provisoria"] as const;
export type ModoDeRedefinicao = (typeof MODOS_DE_REDEFINICAO)[number];

/**
 * Email link when SMTP is available; temporary password when it is not, or when the
 * administrator asks (customer without access to the registered email).
 */
export function pickModoDeRedefinicao(pedido: unknown, emailLigado: boolean): ModoDeRedefinicao {
  const modo = MODOS_DE_REDEFINICAO.find((m) => m === pedido) ?? (emailLigado ? "email" : "provisoria");
  if (modo === "email" && !emailLigado) {
    throw buildErrosDeCampo([
      { path: "modo", message: "Email sending is not configured. Generate a temporary password." },
    ]);
  }
  return modo;
}
