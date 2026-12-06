/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useParams } from "next/navigation";
import type { TTechnicalVisit } from "@/components/technical-visits/types";
import { VISIT_MOTIVOS } from "@/components/technical-visits/visit-display";
import {
  buildTechnicianNames,
  buildTrainingSheets,
  findFotosDaVisita,
} from "@/components/technical-visits/visit-rules";
import { technicalVisitService } from "@/services/technical-visit.service";
// local imports
import { PrintDocument } from "../print-document";
import { PrintHtml } from "../print-html";
import { PrintFields, PrintSection } from "../print-section";

/** Kept under the old name: it is the same API contract. */
export type TTechnicalVisitRecord = TTechnicalVisit;

const CELL = "border border-neutral-300 px-2 py-1 align-top";

const formatDateTime = (value?: string | null) => (value ? new Date(value).toLocaleString("pt-BR") : "—");
const formatDate = (value?: string | null) => (value ? new Date(value).toLocaleDateString("pt-BR") : "—");

const buildTitulo = (visit: Pick<TTechnicalVisit, "visit_number">, prefixo = "Technical visit") =>
  `${prefixo} ${visit.visit_number ? `no. ${visit.visit_number}` : ""}`.trim();

/** Names of the registered contacts. The service desk text is printed separately. */
const contactNames = (visit: TTechnicalVisit) =>
  (visit.contact_records ?? []).map((contact) => contact.name).join(", ");

const buildMotivos = (visit: TTechnicalVisit) =>
  VISIT_MOTIVOS.filter(({ key }) => !!visit[key])
    .map(({ label }): string => label)
    .concat(visit.mot_other && visit.mot_other_description ? [visit.mot_other_description] : [])
    .join(", ");

const joinNames = (items: { name: string }[] | undefined) => (items ?? []).map((item) => item.name).join(", ");

type ListProps = {
  visits: TTechnicalVisit[];
  subtitle?: string | null;
  statusLabel?: string;
};

/** Print document for the technical visits list. */
export const TechnicalVisitsPrintDocument = function TechnicalVisitsPrintDocument(props: ListProps) {
  const { visits, subtitle, statusLabel } = props;

  return (
    <PrintDocument
      title="Technical visits"
      subtitle={subtitle}
      meta={[
        { label: "Status", value: statusLabel },
        { label: "Total", value: `${visits.length} visit(s)` },
      ]}
    >
      {visits.length === 0 ? (
        <p className="text-xs py-4">No technical visits found.</p>
      ) : (
        <table className="w-full border-collapse text-[10px]">
          <thead>
            <tr className="bg-neutral-100 text-left">
              <th className={CELL}>No.</th>
              <th className={CELL}>Entity</th>
              <th className={CELL}>City</th>
              <th className={CELL}>Technician</th>
              <th className={CELL}>Scheduled for</th>
              <th className={CELL}>Status</th>
            </tr>
          </thead>
          <tbody>
            {visits.map((visit) => (
              <tr key={visit.id}>
                <td className={CELL}>{visit.visit_number ?? "—"}</td>
                <td className={CELL}>{visit.entity?.name ?? "—"}</td>
                <td className={CELL}>{visit.city ?? "—"}</td>
                <td className={CELL}>{buildTechnicianNames(visit) || "—"}</td>
                <td className={CELL}>{formatDateTime(visit.scheduled_date)}</td>
                <td className={CELL}>
                  {visit.status_label ?? "—"}
                  {visit.is_overdue ? " (vencida)" : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PrintDocument>
  );
};

type DetailProps = {
  visit: TTechnicalVisit;
  /** The page mounts both visit documents and prints only the chosen one. */
  skip?: boolean;
};

function SignatureLines({ labels }: { labels: string[] }) {
  return (
    <div className="print-avoid-break mt-12 grid grid-cols-2 gap-10 text-center text-[11px]">
      {labels.map((label) => (
        <div key={label}>
          <div className="border-neutral-500 mb-1 border-t" />
          {label}
        </div>
      ))}
    </div>
  );
}

/** Image attachments of the visit, in the report body. */
function FotosDaVisita({ visit }: { visit: TTechnicalVisit }) {
  const { workspaceSlug } = useParams();
  const fotos = findFotosDaVisita(visit.attachments);
  if (!fotos.length) return null;

  return (
    <PrintSection title="Photos">
      <div className="grid grid-cols-2 gap-3">
        {fotos.map((foto) => (
          <figure key={foto.id} className="print-avoid-break m-0">
            <img
              src={technicalVisitService.getAttachmentSrc(workspaceSlug?.toString() ?? "", visit.id, foto.id)}
              alt={foto.name}
              className="max-h-[9cm] w-full object-contain"
            />
            <figcaption className="text-neutral-600 mt-1 text-[9px]">{foto.name}</figcaption>
          </figure>
        ))}
      </div>
    </PrintSection>
  );
}

/** Visit trip report, with a signature field (what comes back signed and completes the visit). */
export const TechnicalVisitPrintDocument = function TechnicalVisitPrintDocument(props: DetailProps) {
  const { visit, skip } = props;

  return (
    <PrintDocument
      title={buildTitulo(visit)}
      subtitle={visit.entity?.name}
      meta={[{ label: "Status", value: visit.status_label }]}
      skip={skip}
    >
      <PrintSection title="Trip report">
        <PrintFields
          items={[
            { label: "Entity", value: visit.entity?.name ?? "—" },
            { label: "City", value: visit.city ?? "—" },
            { label: "Technician(s)", value: buildTechnicianNames(visit) || "—" },
            { label: "System(s)", value: joinNames(visit.projects) || "—" },
            { label: "Features", value: joinNames(visit.modules) || "—" },
            { label: "Period", value: visit.period ?? "—" },
            { label: "Scheduled for", value: formatDateTime(visit.scheduled_date) },
            { label: "Arrival", value: formatDateTime(visit.started_at) },
            { label: "Departure", value: formatDateTime(visit.finished_at) },
            { label: "Reasons", value: buildMotivos(visit) || "—" },
            { label: "Contacts", value: contactNames(visit) || "—" },
            ...(visit.contacts ? [{ label: "Contacts (old system)", value: visit.contacts }] : []),
          ]}
        />
      </PrintSection>

      <PrintSection title="Summary (entity status before the visit)">
        <PrintHtml html={visit.summary} fallback="No summary." />
      </PrintSection>

      <PrintSection title="Conclusion (entity status after the visit)">
        <PrintHtml html={visit.conclusion} fallback="No conclusion." />
      </PrintSection>

      <FotosDaVisita visit={visit} />

      <PrintSection title="Linked tickets">
        {visit.issues?.length ? (
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-neutral-100 text-left">
                <th className={CELL}>Ticket</th>
                <th className={CELL}>Title</th>
                <th className={CELL}>Stage</th>
              </tr>
            </thead>
            <tbody>
              {visit.issues.map((issue) => (
                <tr key={issue.id}>
                  <td className={CELL}>{issue.code}</td>
                  <td className={CELL}>{issue.name}</td>
                  <td className={CELL}>{issue.state?.name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>No linked tickets.</p>
        )}
      </PrintSection>

      <SignatureLines labels={["Support technician", "Department head"]} />
    </PrintDocument>
  );
};

/** Training attendance sheet: one sheet per system of the visit. */
export const TechnicalVisitTrainingPrintDocument = function TechnicalVisitTrainingPrintDocument(props: DetailProps) {
  const { visit, skip } = props;
  const folhas = buildTrainingSheets(visit);

  return (
    <PrintDocument
      title={buildTitulo(visit, "Training attendance sheet")}
      subtitle={visit.entity?.name}
      skip={skip}
    >
      {folhas.map((folha, indice) => (
        <section key={folha.sistema ?? "sem-sistema"} className={indice > 0 ? "print-break-before pt-2" : "pt-2"}>
          <PrintFields
            items={[
              { label: "Entity", value: visit.entity?.name ?? "—" },
              { label: "City", value: visit.city ?? "—" },
              { label: "Date", value: formatDate(visit.started_at ?? visit.scheduled_date) },
              { label: "System", value: folha.sistema ?? "All systems used" },
              { label: "Technician(s)", value: buildTechnicianNames(visit) || "—" },
              { label: "Features", value: folha.funcionalidades.join(", ") || "—" },
            ]}
          />
          <p className="mt-3 text-[11px] leading-snug">
            We declare that we received training on the system {folha.sistema ?? "indicated above"} in its
            features for records, entries, queries and reports, and that we are able to use it in the
            tasks of the department.
          </p>
          <table className="mt-3 w-full border-collapse text-[11px]">
            <thead>
              <tr className="bg-neutral-100 text-left">
                <th className={`${CELL} w-8`}>No.</th>
                <th className={CELL}>Name</th>
                <th className={`${CELL} w-40`}>Position or department</th>
                <th className={`${CELL} w-56`}>Signature</th>
              </tr>
            </thead>
            <tbody>
              {folha.participantes.map((nome, linha) => (
                <tr key={`${linha}-${nome}`} className="h-8">
                  <td className={CELL}>{linha + 1}</td>
                  <td className={CELL}>{nome}</td>
                  <td className={CELL} />
                  <td className={CELL} />
                </tr>
              ))}
            </tbody>
          </table>
          <SignatureLines labels={["Support technician", "Department head"]} />
        </section>
      ))}
    </PrintDocument>
  );
};
