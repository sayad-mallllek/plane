/**
 * Stage rules for the SAC migration (scripts/migrate-sac.ts).
 *
 * **Triagem is a Quality ticket with no owner.** The first version of the importer
 * used "went through IT at some point" to separate Triagem from Em Teste, which
 * threw into Triagem tickets that were already with someone in Quality — the triage
 * queue became the whole sector's queue.
 *
 * In the legacy system each sector's assignee lives in its own column
 * (`chamados_gdq`, `chamados_ti`, `chamados_ate`, `chamados_gp`), and it does not always
 * point to someone FROM THAT sector: only someone from Quality
 * counts as the Quality owner.
 */
import { describe, expect, it } from "bun:test";
import {
  COLUNAS_RESPONSAVEL_SQL,
  RESPONSAVEL_POR_SETOR,
  ehSetorQualidade,
  stateNameForChamado,
} from "../../scripts/migrate-sac";

const SEM_DONO = false;
const COM_DONO = true;

describe("stateNameForChamado", () => {
  describe("closed", () => {
    it("becomes Concluído regardless of sector or owner", () => {
      for (const setor of ["gestao de qualidade", "TI", "atendimento", "cliente"]) {
        expect(stateNameForChamado("encerrado", setor, SEM_DONO)).toBe("Concluído");
        expect(stateNameForChamado("encerrado", setor, COM_DONO)).toBe("Concluído");
      }
      expect(stateNameForChamado("encerrado parcialmente", "gestao de qualidade", SEM_DONO)).toBe("Concluído");
    });

    it("ignores whitespace and case in the status", () => {
      expect(stateNameForChamado("  ENCERRADO  ", "gestao de qualidade", COM_DONO)).toBe("Concluído");
    });
  });

  describe("Quality — the point of the change", () => {
    it("with no Quality owner it goes to Triagem", () => {
      expect(stateNameForChamado("em andamento", "gestao de qualidade", SEM_DONO)).toBe("Triagem");
    });

    it("with a Quality owner it goes to Em Análise", () => {
      expect(stateNameForChamado("em andamento", "gestao de qualidade", COM_DONO)).toBe("Em Análise");
    });

    it("also applies to 'aguardando resposta'", () => {
      expect(stateNameForChamado("aguardando resposta", "gestao de qualidade", SEM_DONO)).toBe("Triagem");
      expect(stateNameForChamado("aguardando resposta", "gestao de qualidade", COM_DONO)).toBe("Em Análise");
    });
  });

  describe("other sectors", () => {
    it("IT goes to Em Desenvolvimento", () => {
      expect(stateNameForChamado("em andamento", "TI", SEM_DONO)).toBe("Em Desenvolvimento");
    });

    it("the owner does not change the stage outside Quality", () => {
      for (const setor of ["TI", "atendimento", "gestao de projetos", "representante"]) {
        expect(stateNameForChamado("em andamento", setor, SEM_DONO)).toBe(
          stateNameForChamado("em andamento", setor, COM_DONO),
        );
      }
    });

    it("an unknown sector falls into Em Desenvolvimento instead of disappearing", () => {
      expect(stateNameForChamado("em andamento", "Escolha", SEM_DONO)).toBe("Em Desenvolvimento");
      expect(stateNameForChamado("em andamento", "", SEM_DONO)).toBe("Em Desenvolvimento");
    });
  });
});

describe("ehSetorQualidade", () => {
  it("recognizes the legacy label and its variations", () => {
    for (const setor of ["gestao de qualidade", "Gestão de Qualidade", "  QUALIDADE ", "quality assurance"]) {
      expect(ehSetorQualidade(setor)).toBe(true);
    }
  });

  it("does not confuse it with other sectors", () => {
    for (const setor of ["TI", "atendimento", "gestao de projetos", "representante", "cliente", ""]) {
      expect(ehSetorQualidade(setor)).toBe(false);
    }
  });
});

describe("RESPONSAVEL_POR_SETOR", () => {
  it("points to the right column for each sector", () => {
    expect(RESPONSAVEL_POR_SETOR("gestao de qualidade")).toBe("chamados_gdq");
    expect(RESPONSAVEL_POR_SETOR("TI")).toBe("chamados_ti");
    expect(RESPONSAVEL_POR_SETOR("atendimento")).toBe("chamados_ate");
    expect(RESPONSAVEL_POR_SETOR("gestao de projetos")).toBe("chamados_gp");
  });

  it("a sector with no own assignee returns undefined", () => {
    expect(RESPONSAVEL_POR_SETOR("cliente")).toBeUndefined();
    expect(RESPONSAVEL_POR_SETOR("representante")).toBeUndefined();
    expect(RESPONSAVEL_POR_SETOR("")).toBeUndefined();
  });

  it("'TI' does not capture sectors that merely contain the letters t-i", () => {
    // "atendimento" contains "ti"; if the IT pattern were loose, the support
    // assignee would be read from the wrong column.
    expect(RESPONSAVEL_POR_SETOR("atendimento")).toBe("chamados_ate");
  });
});

describe("COLUNAS_RESPONSAVEL_SQL", () => {
  /**
   * The ticket SELECT is built from the sector map. Listing the columns by
   * hand made the first version bring only `chamados_gdq`: the other
   * sectors arrived as `undefined` and the importer stored 9,432 assignees
   * instead of ~37,000, with no error at all.
   */
  it("brings a column for each sector with an assignee", () => {
    for (const setor of ["gestao de qualidade", "TI", "atendimento", "gestao de projetos"]) {
      expect(COLUNAS_RESPONSAVEL_SQL).toContain(`c.${RESPONSAVEL_POR_SETOR(setor)}`);
    }
  });

  it("is a ready-to-use list for the SELECT, with no duplicates", () => {
    const colunas = COLUNAS_RESPONSAVEL_SQL.split(", ");
    expect(colunas).toEqual([...new Set(colunas)]);
    expect(colunas.every((c) => c.startsWith("c.chamados_"))).toBe(true);
  });
});
