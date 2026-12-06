/**
 * What gets lost when closing the ticket, per ticket: a comment being processed
 * (the AI analysis and saving take a few seconds) and a comment written but
 * not yet sent. Whoever closed the peek in those cases lost the text without warning.
 * The peek and the page consult this registry before leaving.
 *
 * Processing is a count, not a boolean: two submissions on the same ticket
 * only release when both finish.
 */
import { action, computed, makeObservable, observable } from "mobx";

export type TAvisoDeSaida = "processando" | "rascunho";

export class ComentariosEmProcessamento {
  emAndamento = observable.map<string, number>();
  rascunhos = observable.set<string>();

  constructor() {
    makeObservable(this, {
      start: action,
      end: action,
      setRascunho: action,
      hasAlgumProcessando: computed,
      hasAlgoParaPerder: computed,
    });
  }

  start = (issueId: string) => {
    this.emAndamento.set(issueId, (this.emAndamento.get(issueId) ?? 0) + 1);
  };

  end = (issueId: string) => {
    const restantes = (this.emAndamento.get(issueId) ?? 0) - 1;
    if (restantes > 0) {
      this.emAndamento.set(issueId, restantes);
      return;
    }
    this.emAndamento.delete(issueId);
  };

  isProcessando = (issueId: string): boolean => this.emAndamento.has(issueId);

  setRascunho = (issueId: string, hasTexto: boolean) => {
    if (hasTexto) {
      this.rascunhos.add(issueId);
      return;
    }
    this.rascunhos.delete(issueId);
  };

  /** Waiting beats discarding: with a submission in progress, the notice is to wait. */
  readAvisoDeSaida = (issueId: string): TAvisoDeSaida | null => {
    if (this.isProcessando(issueId)) return "processando";
    if (this.rascunhos.has(issueId)) return "rascunho";
    return null;
  };

  get hasAlgumProcessando(): boolean {
    return this.emAndamento.size > 0;
  }

  get hasAlgoParaPerder(): boolean {
    return this.hasAlgumProcessando || this.rascunhos.size > 0;
  }
}

export const comentariosEmProcessamento = new ComentariosEmProcessamento();
