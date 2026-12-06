/**
 * New technical visit. Opened from the visit list or from the "Create visit" action in the
 * ticket detail; in the second case the visit is born linked to the ticket and the
 * API fills in entity, city and system from it.
 */
import { useState } from "react";
import { observer } from "mobx-react";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import { EntityDropdown } from "@/components/dropdowns/entity";
import { MemberDropdown } from "@/components/dropdowns/member/dropdown";
import { SeletorDeContatos } from "@/components/entity-contacts";
import { useUser } from "@/hooks/store/user";
import { technicalVisitService } from "@/services/technical-visit.service";
import type { TTechnicalVisit, TVisitApiError } from "./types";
import { INPUT_CLASS, VisitFieldError, fromDateTimeLocal } from "./visit-display";
import { mapVisitErrors } from "./visit-rules";

export type TVisitSourceIssue = { id: string; code: string; name: string; entityId?: string | null };

type Props = {
  workspaceSlug: string;
  onClose: () => void;
  onCreated: (visit: TTechnicalVisit) => void;
  /** Source ticket, when the visit is opened from the ticket detail. */
  sourceIssue?: TVisitSourceIssue;
};

type TForm = {
  entity_id: string | null;
  city: string;
  scheduled_date: string;
  technician_id: string | null;
  technician2_id: string | null;
  contact_ids: string[];
};

const buildPayload = (form: TForm, sourceIssue?: TVisitSourceIssue) => ({
  ...form,
  // An empty city lets the API use the entity's.
  city: form.city.trim() || undefined,
  scheduled_date: fromDateTimeLocal(form.scheduled_date),
  issue_ids: sourceIssue ? [sourceIssue.id] : [],
});

export const CreateVisitModal = observer(function CreateVisitModal(props: Props) {
  const { workspaceSlug, onClose, onCreated, sourceIssue } = props;
  const { data: currentUser } = useUser();
  const [form, setForm] = useState<TForm>({
    entity_id: sourceIssue?.entityId ?? null,
    city: "",
    scheduled_date: "",
    technician_id: currentUser?.id ?? null,
    technician2_id: null,
    contact_ids: [],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const update = <K extends keyof TForm>(key: K, value: TForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const onEntityChange = (entityId: string | null, entity?: { city?: string | null }) =>
    setForm((f) => ({ ...f, entity_id: entityId, city: entity?.city ?? "", contact_ids: [] }));

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const visit = await technicalVisitService.create(workspaceSlug, buildPayload(form, sourceIssue));
      setToast({ type: TOAST_TYPE.SUCCESS, title: `Visita ${visit.visit_number ?? ""} criada.` });
      onCreated(visit);
      onClose();
    } catch (erro) {
      setErrors(mapVisitErrors(erro));
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Could not create the visit.",
        message: (erro as TVisitApiError)?.detail,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    // ModalCore (z-30) and not a z-50 div: the selectors open in a z-30 portal and
    // ended up behind the modal.
    <ModalCore isOpen handleClose={onClose} position={EModalPosition.CENTER} width={EModalWidth.MD}>
      <div className="p-6">
        <h2 className="text-base mb-1 font-semibold">New technical visit</h2>
        {sourceIssue && (
          <p className="mb-3 text-12 text-secondary">
            Vinculada ao chamado {sourceIssue.code}: {sourceIssue.name}
          </p>
        )}
        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-12 text-secondary">Entity</label>
            <EntityDropdown
              workspaceSlug={workspaceSlug}
              value={form.entity_id}
              onChange={onEntityChange}
              placeholder={sourceIssue ? "Ticket entity" : "Select entity"}
              className="w-full"
            />
            <VisitFieldError message={errors.entity_id} />
          </div>
          <div>
            <label className="mb-1 block text-12 text-secondary">City</label>
            <input
              className={INPUT_CLASS}
              value={form.city}
              onChange={(e) => update("city", e.target.value)}
              placeholder="Comes from the entity"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-12 text-secondary">Technician</label>
              <MemberDropdown
                value={form.technician_id}
                onChange={(id) => update("technician_id", id)}
                multiple={false}
                buttonVariant="border-with-text"
                placeholder="Technician"
                className="w-full"
                buttonClassName="w-full"
              />
              <VisitFieldError message={errors.technician_id} />
            </div>
            <div>
              <label className="mb-1 block text-12 text-secondary">2nd technician</label>
              <MemberDropdown
                value={form.technician2_id}
                onChange={(id) => update("technician2_id", id)}
                multiple={false}
                buttonVariant="border-with-text"
                placeholder="None"
                className="w-full"
                buttonClassName="w-full"
              />
              <VisitFieldError message={errors.technician2_id} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-12 text-secondary">Scheduled date</label>
            <input
              type="datetime-local"
              className={INPUT_CLASS}
              value={form.scheduled_date}
              onChange={(e) => update("scheduled_date", e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-12 text-secondary">Assignees</label>
            <SeletorDeContatos
              workspaceSlug={workspaceSlug}
              entityId={form.entity_id}
              value={form.contact_ids}
              onChange={(contactIds) => update("contact_ids", contactIds)}
            />
          </div>
          <VisitFieldError message={errors.issue_ids} />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded px-3 py-1.5 text-13 text-secondary hover:text-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded bg-accent-primary px-4 py-1.5 text-13 font-medium text-white hover:bg-accent-primary/90 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Create visit"}
            </button>
          </div>
        </form>
      </div>
    </ModalCore>
  );
});
