/**
 * Fictitious ombudsman entries for the team to test the flow in staging: read,
 * open the request and follow the process. Pure: `seed-ouvidorias.ts`
 * saves what comes out of here.
 */
import type { Prisma } from "@prisma/client";
import { OUVIDORIA_KIND, onlyDigitos, type OuvidoriaKind } from "@modules/ouvidoria/ouvidoria.rules";

/** Protocol prefix: it is how the seed recognizes what it already saved. */
export const PROTOCOLO_DE_TESTE = "TESTE-OUV-";

type Modelo = { kind: OuvidoriaKind; name: string; phone: string; message: string; lida?: boolean };

const MODELOS: Modelo[] = [
  {
    kind: OUVIDORIA_KIND.RECLAMACAO,
    name: "Ana Paula Ribeiro",
    phone: "(67) 99812-4410",
    message:
      "I opened a ticket about issuing the property tax slip two weeks ago and so far nobody has replied. The taxpayer is pressing the city hall every day.",
  },
  {
    kind: OUVIDORIA_KIND.SUGESTAO,
    name: "Marcos Vinícius Teixeira",
    phone: "(67) 99631-2207",
    message:
      "It would be very useful to export the revenue report straight to a spreadsheet, without having to generate the PDF and copy the values.",
  },
  {
    kind: OUVIDORIA_KIND.RECLAMACAO,
    name: "Juliana Ferreira Lopes",
    phone: "(67) 98407-1193",
    message:
      "The technician who came on the visit was very attentive, but the payroll update left the vacation calculation wrong for three employees.",
  },
  {
    kind: OUVIDORIA_KIND.SUGESTAO,
    name: "Roberto Carlos Nunes",
    phone: "(67) 99245-8870",
    message:
      "I would like to suggest an online training on the commitments module for the new accounting employees.",
    lida: true,
  },
  {
    kind: OUVIDORIA_KIND.RECLAMACAO,
    name: "Fernanda Alves Moreira",
    phone: "(67) 99178-3302",
    message:
      "Service over WhatsApp took more than an hour to reply yesterday afternoon. We needed to close the trial balance the same day.",
  },
  {
    kind: OUVIDORIA_KIND.SUGESTAO,
    name: "Eduardo Santos Pereira",
    phone: "(67) 98822-5561",
    message:
      "The transparency portal could show contracts by department, with a filter by year. Residents ask for this often.",
  },
  {
    kind: OUVIDORIA_KIND.RECLAMACAO,
    name: "Patrícia Gomes da Silva",
    phone: "(67) 99504-6619",
    message:
      "The electronic invoice gets no response from the city hall since the last update. We already restarted the computer and the problem continues.",
    lida: true,
  },
  {
    kind: OUVIDORIA_KIND.SUGESTAO,
    name: "Luiz Henrique Barbosa",
    phone: "(67) 99367-0042",
    message:
      "It would be good to get an email notice when the ticket changes stage, so we do not need to call to check progress.",
  },
  {
    kind: OUVIDORIA_KIND.RECLAMACAO,
    name: "Cláudia Regina Souza",
    phone: "(67) 98113-7725",
    message:
      "We were charged for a deployment service that was already in the contract. I ask that the responsible department check and reply.",
  },
  {
    kind: OUVIDORIA_KIND.SUGESTAO,
    name: "Thiago Martins Rocha",
    phone: "(67) 99690-3318",
    message:
      "The employee registration could warn when the CPF already exists in another assignment, to avoid duplicate records.",
  },
];

const HORA = 3_600_000;
/** Interval between one arrival and the next, so the list does not all come out in the same minute. */
const INTERVALO = 7 * HORA;

type Entrada = {
  workspaceId: string;
  entidades: { id: string; cnpj: string | null }[];
  /** Who appears as the reader of those that come out already read. Without it, all stay unread. */
  leitorId: string | null;
  agora: Date;
};

const buildProtocolo = (indice: number) => `${PROTOCOLO_DE_TESTE}${String(indice + 1).padStart(2, "0")}`;

export function buildOuvidoriasDeTeste({
  workspaceId,
  entidades,
  leitorId,
  agora,
}: Entrada): Prisma.OuvidoriaUncheckedCreateInput[] {
  if (!entidades.length) return [];

  return MODELOS.map((modelo, indice) => {
    const entidade = entidades[indice % entidades.length]!;
    const createdAt = new Date(agora.getTime() - (indice + 1) * INTERVALO);
    const lida = !!modelo.lida && !!leitorId;
    return {
      workspaceId,
      kind: modelo.kind,
      entityId: entidade.id,
      cnpj: onlyDigitos(entidade.cnpj),
      name: modelo.name,
      phone: modelo.phone,
      message: modelo.message,
      protocol: buildProtocolo(indice),
      createdAt,
      readAt: lida ? new Date(createdAt.getTime() + HORA) : null,
      readById: lida ? leitorId : null,
    };
  });
}
