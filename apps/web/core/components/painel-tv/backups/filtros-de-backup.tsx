/**
 * Filter bar of the backups panel. It only appears to whoever is using the
 * panel (logged in, or with `?interativo=1`): on the wall nobody clicks anything.
 *
 * Each choice goes to the URL, so the filter the infra team built is sent by
 * link and arrives the same on the other side.
 */
import { Search, X } from "lucide-react";
import { FUNDO_DO_CARTAO } from "../cores";
import {
  ORDENS_DO_BACKUP,
  ROTULO_DA_ORDEM,
  ROTULO_DA_SITUACAO,
  SISTEMAS_DO_BACKUP,
  SITUACOES_DO_BACKUP,
  isSituacaoDoBackup,
  type FiltrosDoBackup,
  type OrdemDoBackup,
} from "./backups-helpers";

type Props = {
  filtros: FiltrosDoBackup;
  dias: number;
  aoFiltrar: (parciais: Partial<FiltrosDoBackup>) => void;
  aoTrocarDias: (dias: number) => void;
};

const CAIXA = "rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-lg text-white";

/** Bare `<select>`: the page runs outside the product layout, without its components. */
function Escolha({
  rotulo,
  valor,
  aoMudar,
  children,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-2">
      <span className="text-base text-white/60">{rotulo}</span>
      <select className={CAIXA} value={valor} onChange={(evento) => aoMudar(evento.target.value)}>
        {children}
      </select>
    </label>
  );
}

export function FiltrosDeBackup({ filtros, dias, aoFiltrar, aoTrocarDias }: Props) {
  const temFiltro = filtros.entidade !== "" || filtros.sistema !== null || filtros.situacao !== null;

  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl px-4 py-3"
      style={{ backgroundColor: FUNDO_DO_CARTAO }}
    >
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-white/40"
          aria-hidden
        />
        <input
          type="search"
          className={`${CAIXA} w-72 pl-10`}
          placeholder="Search entity or code"
          value={filtros.entidade}
          onChange={(evento) => aoFiltrar({ entidade: evento.target.value })}
          aria-label="Search entity or code"
        />
      </div>

      <Escolha
        rotulo="System"
        valor={filtros.sistema === null ? "" : String(filtros.sistema)}
        aoMudar={(valor) => aoFiltrar({ sistema: valor === "" ? null : Number(valor) })}
      >
        <option value="">All</option>
        {SISTEMAS_DO_BACKUP.map((sistema) => (
          <option key={sistema.codigo} value={sistema.codigo}>
            {sistema.nome}
          </option>
        ))}
      </Escolha>

      <Escolha
        rotulo="Status"
        valor={filtros.situacao ?? ""}
        aoMudar={(valor) => aoFiltrar({ situacao: isSituacaoDoBackup(valor) ? valor : null })}
      >
        <option value="">All</option>
        {SITUACOES_DO_BACKUP.map((situacao) => (
          <option key={situacao} value={situacao}>
            {ROTULO_DA_SITUACAO[situacao]}
          </option>
        ))}
      </Escolha>

      <Escolha rotulo="Sort" valor={filtros.ordem} aoMudar={(valor) => aoFiltrar({ ordem: valor as OrdemDoBackup })}>
        {ORDENS_DO_BACKUP.map((ordem) => (
          <option key={ordem} value={ordem}>
            {ROTULO_DA_ORDEM[ordem]}
          </option>
        ))}
      </Escolha>

      <label className="flex items-center gap-2">
        <span className="text-base text-white/60">Window</span>
        <input
          type="number"
          min={1}
          max={30}
          className={`${CAIXA} w-24`}
          value={dias}
          onChange={(evento) => aoTrocarDias(Number(evento.target.value))}
          aria-label="Window in days"
        />
        <span className="text-base text-white/60">day(s)</span>
      </label>

      {temFiltro && (
        <button
          type="button"
          onClick={() => aoFiltrar({ entidade: "", sistema: null, situacao: null })}
          className="text-base flex items-center gap-1 rounded-lg border border-white/20 px-3 py-2 text-white/70 transition hover:text-white"
        >
          <X className="size-4" aria-hidden />
          Clear filters
        </button>
      )}
    </div>
  );
}
