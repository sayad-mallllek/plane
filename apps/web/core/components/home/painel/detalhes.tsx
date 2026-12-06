/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import { CalendarDays, Clock, Layers, Mail, ShieldCheck, UserRound, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
// hooks
import { usePerfilDaHome } from "@/hooks/use-home-painel";
// services
import type { TPerfilDaHome } from "@/services/home-painel.service";
// local imports
import { CartaoDoPainel, EsqueletoDoCartao } from "./cartao";
import { SEM_VALOR, formatDataLonga, formatTempoRelativo } from "./painel-rules";

type TLinhaDeDetalhe = { icone: LucideIcon; rotulo: string; valor: ReactNode };

function ListaDeDetalhes({ linhas }: { linhas: TLinhaDeDetalhe[] }) {
  return (
    <dl className="flex flex-col gap-3.5">
      {linhas.map(({ icone: Icone, rotulo, valor }) => (
        <div key={rotulo} className="flex items-start gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-layer-1 text-tertiary dark:bg-layer-2">
            <Icone aria-hidden className="size-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <dt className="text-11 text-tertiary">{rotulo}</dt>
            <dd className="text-13 break-words text-primary">{valor}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

/** Short label of a system; the full name stays in the title. */
function EtiquetaDeSistema({ texto, titulo }: { texto: string; titulo?: string }) {
  return (
    <span
      title={titulo}
      className="inline-flex max-w-40 items-center rounded-md bg-layer-1 px-1.5 py-0.5 text-11 text-secondary dark:bg-layer-2"
    >
      <span className="truncate">{texto}</span>
    </span>
  );
}

/** The API already summarizes: a text when the list does not fit, otherwise up to six labels and the "+N". */
function SistemasDaPessoa({ resumo }: { resumo: TPerfilDaHome["sistemas_resumo"] }) {
  if (resumo.texto) return <>{resumo.texto}</>;
  if (!resumo.etiquetas.length) return <>{SEM_VALOR}</>;
  return (
    <span className="mt-0.5 flex flex-wrap gap-1">
      {resumo.etiquetas.map((sistema) => (
        <EtiquetaDeSistema key={sistema.id} texto={sistema.name} titulo={sistema.name} />
      ))}
      {resumo.restantes > 0 && <EtiquetaDeSistema texto={`+${resumo.restantes}`} />}
    </span>
  );
}

/** Rows without data disappear: better to show nothing than an empty value. */
const buildDetalhes = (perfil: TPerfilDaHome): TLinhaDeDetalhe[] =>
  [
    { icone: CalendarDays, rotulo: "Joined", valor: perfil.entrou_em ? formatDataLonga(perfil.entrou_em) : null },
    { icone: ShieldCheck, rotulo: "Role", valor: perfil.papel },
    { icone: Users, rotulo: "Team", valor: perfil.equipe },
    {
      icone: Layers,
      rotulo: "Systems they work on",
      valor: <SistemasDaPessoa resumo={perfil.sistemas_resumo} />,
    },
    { icone: Mail, rotulo: "Email", valor: perfil.email },
  ].filter((linha) => linha.valor);

export function DetalhesDaPessoa({ workspaceSlug }: { workspaceSlug: string }) {
  const { data: perfil, isLoading } = usePerfilDaHome(workspaceSlug);
  return (
    <CartaoDoPainel titulo="Details">
      {isLoading || !perfil ? <EsqueletoDoCartao linhas={5} /> : <ListaDeDetalhes linhas={buildDetalhes(perfil)} />}
    </CartaoDoPainel>
  );
}

const buildAcesso = (perfil: TPerfilDaHome, agora: Date): TLinhaDeDetalhe[] =>
  [
    {
      icone: Clock,
      rotulo: "Last access",
      valor: perfil.ultimo_acesso ? (
        <time dateTime={perfil.ultimo_acesso} title={formatDataLonga(perfil.ultimo_acesso)}>
          {formatTempoRelativo(perfil.ultimo_acesso, agora)}
        </time>
      ) : null,
    },
    { icone: UserRound, rotulo: "Manager", valor: perfil.gestor },
  ].filter((linha) => linha.valor);

export function AcessoDaPessoa({ workspaceSlug }: { workspaceSlug: string }) {
  const { data: perfil, isLoading } = usePerfilDaHome(workspaceSlug);
  const linhas = perfil ? buildAcesso(perfil, new Date()) : [];
  if (!isLoading && !linhas.length) return null;
  return (
    <CartaoDoPainel titulo="Activity">
      {isLoading ? <EsqueletoDoCartao linhas={2} /> : <ListaDeDetalhes linhas={linhas} />}
    </CartaoDoPainel>
  );
}

/** "Details" widget of the grid: the person's details and, below, the last access and the manager. */
export function DetalhesDaHome({ workspaceSlug }: { workspaceSlug: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-5 *:last:grow">
      <DetalhesDaPessoa workspaceSlug={workspaceSlug} />
      <AcessoDaPessoa workspaceSlug={workspaceSlug} />
    </div>
  );
}
