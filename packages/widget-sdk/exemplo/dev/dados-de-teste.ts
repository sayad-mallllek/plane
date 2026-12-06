/**
 * Fake gateway responses to develop without the platform. Change freely:
 * each key is the route after /api/v1/widget-sdk.
 */
const agora = new Date().toISOString();

const chamado = (sequencia: number, nome: string, etapa: string) => ({
  id: `chamado-${sequencia}`,
  sequence_id: sequencia,
  name: nome,
  priority: "medium",
  state: { id: `etapa-${etapa}`, name: etapa, group: "started" },
  assignees: [],
  labels: [],
  entity_id: null,
  project_id: "sistema-1",
  workspace_id: "espaco-1",
  created_at: agora,
  updated_at: agora,
  completed_at: null,
});

const ROTAS: Record<string, unknown> = {
  "/users/me": {
    id: "pessoa-1",
    email: "ana@company.com",
    display_name: "ana",
    first_name: "Ana",
    last_name: "Souza",
    avatar_url: null,
  },
  "/stats/overview": {
    worker_items_total: 128,
    worker_items_open: 17,
    worker_items_closed: 111,
    intakes_total: 9,
    actions_total: 128,
  },
  "/worker-items": {
    data: [
      chamado(42, "Error issuing payment slip", "In service"),
      chamado(41, "SPED import stopped midway", "In service"),
      chamado(39, "Question about payroll closing", "Waiting for client"),
    ],
    page: 0,
    total: 3,
    total_pages: 1,
  },
};

export const readDadosDeTeste = (rota: string): unknown => ROTAS[rota.replace(/\/$/, "")];
