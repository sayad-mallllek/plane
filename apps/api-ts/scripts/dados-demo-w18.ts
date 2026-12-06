/**
 * Demo data for W18 (plane_w18 database): entities in MS cities,
 * tickets in the panel stages, chat conversations and a panel key.
 * Only for checking in the browser — does not go into the repository.
 */
import prisma from "@db";
const SLUG = "quality";

const CIDADES: { nome: string; cidade: string; legacyId: number | null }[] = [
  { nome: "City Hall of Campo Grande", cidade: "Campo Grande", legacyId: null },
  { nome: "City Council of Campo Grande", cidade: "Campo Grande", legacyId: null },
  { nome: "City Hall of Dourados", cidade: "Dourados", legacyId: null },
  { nome: "City Hall of Três Lagoas", cidade: "Três Lagoas", legacyId: null },
  { nome: "City Hall of Corumbá", cidade: "Corumbá", legacyId: null },
  { nome: "City Hall of Ponta Porã", cidade: "Ponta Porã", legacyId: null },
  { nome: "City Hall of Naviraí", cidade: "Naviraí", legacyId: null },
  { nome: "City Hall of Caracol", cidade: "Caracol", legacyId: 3 },
  { nome: "City Hall of Corguinho", cidade: "Corguinho", legacyId: 4 },
  { nome: "City Hall of Rio Negro", cidade: "Rio Negro", legacyId: 8 },
  { nome: "City Hall of Selvíria", cidade: "Selvíria", legacyId: 137 },
  { nome: "Pantanal Intermunicipal Consortium", cidade: "Cuiabá", legacyId: null },
];

const ETAPAS: { nome: string; grupo: string; sequencia: number }[] = [
  { nome: "Triagem", grupo: "triage", sequencia: 1000 },
  { nome: "Pendências", grupo: "backlog", sequencia: 2000 },
  { nome: "A Fazer", grupo: "unstarted", sequencia: 3000 },
  { nome: "Em Análise", grupo: "started", sequencia: 4000 },
  { nome: "Em Desenvolvimento", grupo: "started", sequencia: 5000 },
  { nome: "Em Teste", grupo: "started", sequencia: 6000 },
  { nome: "Concluído", grupo: "completed", sequencia: 7000 },
  { nome: "Cancelado", grupo: "cancelled", sequencia: 8000 },
];

const TITULOS = [
  "Property tax slip does not issue",
  "Revenue report with wrong amount",
  "SIAFIC import failed",
  "Payroll does not close",
  "Electronic invoice with no response",
  "Transparency portal is down",
  "Commitment does not save the appropriation",
  "Stockroom integration stopped",
  "Duplicate employee record",
  "Trial balance does not match the ledger",
  "Clearance certificate comes out blank",
  "Taxpayer login refused",
];

const PRIORIDADES = ["urgent", "high", "medium", "low", "none"];

async function main() {
  const ws = await prisma.workspace.findFirstOrThrow({ where: { slug: SLUG } });
  const dono = await prisma.user.findFirstOrThrow({ where: { email: "admin@plane.so" } });

  const projetos = await Promise.all(
    [
      { name: "SIART", identifier: "SIART", emoji: "127963" },
      { name: "ARH", identifier: "ARH", emoji: "128101" },
      { name: "Accounting", identifier: "CONTAB", emoji: "128202" },
    ].map(async (dados) => {
      const existente = await prisma.project.findFirst({ where: { workspaceId: ws.id, identifier: dados.identifier } });
      if (existente) return existente;
      const projeto = await prisma.project.create({
        data: {
          workspaceId: ws.id,
          name: dados.name,
          identifier: dados.identifier,
          createdById: dono.id,
          iconProp: { in_use: "emoji", emoji: { value: dados.emoji } },
        },
      });
      await prisma.projectMember.create({
        data: { projectId: projeto.id, workspaceId: ws.id, memberId: dono.id, role: 20, isActive: true },
      });
      await prisma.state.createMany({
        data: ETAPAS.map((etapa) => ({
          projectId: projeto.id,
          workspaceId: ws.id,
          name: etapa.nome,
          group: etapa.grupo,
          sequence: etapa.sequencia,
          color: "#3987e5",
          slug: etapa.nome.toLowerCase().replace(/\s+/g, "-"),
          default: etapa.nome === "Pendências",
        })),
      });
      return projeto;
    })
  );

  const entidades = await Promise.all(
    CIDADES.map(async (dados) => {
      const existente = await prisma.entity.findFirst({ where: { workspaceId: ws.id, name: dados.nome } });
      if (existente) return existente;
      return prisma.entity.create({
        data: {
          workspaceId: ws.id,
          name: dados.nome,
          city: dados.cidade,
          state: dados.cidade === "Cuiabá" ? "MT" : "MS",
          legacyId: dados.legacyId,
          isActive: true,
        },
      });
    })
  );

  const etapasPorProjeto = new Map<string, Map<string, string>>();
  for (const projeto of projetos) {
    const etapas = await prisma.state.findMany({ where: { projectId: projeto.id } });
    etapasPorProjeto.set(projeto.id, new Map(etapas.map((e) => [e.name, e.id])));
  }

  const jaTem = await prisma.issue.count({ where: { workspaceId: ws.id } });
  if (jaTem >= 60) {
    console.log(`[demo] ${jaTem} tickets already exist; nothing to create.`);
    return;
  }

  const distribuicao: { etapa: string; quantos: number }[] = [
    { etapa: "Triagem", quantos: 14 },
    { etapa: "Pendências", quantos: 9 },
    { etapa: "A Fazer", quantos: 11 },
    { etapa: "Em Análise", quantos: 8 },
    { etapa: "Em Desenvolvimento", quantos: 12 },
    { etapa: "Em Teste", quantos: 10 },
    { etapa: "Concluído", quantos: 16 },
  ];

  let indice = 0;
  for (const linha of distribuicao) {
    for (let i = 0; i < linha.quantos; i++) {
      indice += 1;
      const projeto = projetos[indice % projetos.length]!;
      const entidade = entidades[indice % entidades.length]!;
      const prioridade = PRIORIDADES[indice % PRIORIDADES.length]!;
      const criadoEm = new Date(Date.now() - (indice % 40) * 86_400_000);
      const chamado = await prisma.issue.create({
        data: {
          workspaceId: ws.id,
          projectId: projeto.id,
          name: `${TITULOS[indice % TITULOS.length]}`,
          descriptionStripped: "Demo ticket for the TV panel.",
          priority: prioridade,
          stateId: etapasPorProjeto.get(projeto.id)!.get(linha.etapa)!,
          entityId: entidade.id,
          createdById: dono.id,
          createdAt: criadoEm,
          completedAt: linha.etapa === "Concluído" ? new Date(Date.now() - (indice % 5) * 86_400_000) : null,
        },
      });
      // Half of the "A Fazer"/"Pendências" tickets with an assignee, so the
      // IT panel has both columns filled.
      if (indice % 2 === 0) {
        await prisma.issueAssignee.create({
          data: { issueId: chamado.id, assigneeId: dono.id, projectId: projeto.id, workspaceId: ws.id },
        });
      }
    }
  }

  console.log(`[demo] ${indice} tickets created in ${projetos.length} systems and ${entidades.length} entities.`);
}

main()
  .catch((erro) => {
    console.error(erro);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
