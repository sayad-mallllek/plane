/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { X } from "lucide-react";
import { Button } from "@plane/propel/button";
import { Dialog, EDialogWidth } from "@plane/propel/dialog";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { TEntityContact } from "@plane/types";
// components
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
// helpers
import { applyApiFieldErrors } from "@/helpers/api-field-errors.helper";
// hooks
import { useEntities } from "@/hooks/use-entities";
import { useEntityContactTypes } from "@/hooks/use-entity-contacts";
// services
import entityContactService, { type TEntityContactPayload } from "@/services/entity-contact.service";
// local imports
import { formatTelefone, telefoneInvalido } from "./helpers";
import {
  buildFormularioInicial,
  toFormulario,
  type TFormulario,
} from "@/components/entity-contacts/formulario-do-contato";
import { AvisoDeRepetido } from "./aviso-de-repetido";
import { SeletorDeSistemas } from "./seletor-de-sistemas";

/** `phone_digits` is derived on the server — the client never sends it. */
function buildPayload(form: TFormulario): TEntityContactPayload {
  return {
    name: form.name.trim(),
    entity_id: form.entity_id || null,
    type_id: form.type_id || null,
    email: form.email.trim() || null,
    phone: form.phone.trim() || null,
    birth_date: form.birth_date || null,
    notes: form.notes.trim() || null,
    is_active: form.is_active,
    receive_messages: form.receive_messages,
    project_ids: form.project_ids,
  };
}

type Props = {
  open: boolean;
  onClose: () => void;
  workspaceSlug: string;
  /** Absent creates; present edits. */
  contact?: TEntityContact | null;
  /** Pre-selected entity — locks the field when the modal is born inside it. */
  entityId?: string | null;
  travarEntidade?: boolean;
  /** Name already typed on another screen (the visit selector search). */
  nomeInicial?: string;
  /**
   * Phone already known (the WhatsApp number of whoever is in the conversation).
   * Without it the contact is born without a phone and the next conversation from the same number
   * goes back to not identifying anyone.
   */
  telefoneInicial?: string;
  /** Email already known (what the client entered in the site chat). */
  emailInicial?: string;
  onSaved: (contact: TEntityContact) => void;
};

const campoTexto =
  "w-full rounded border border-subtle bg-surface-2 px-3 py-2 text-sm text-primary outline-none focus:border-accent-primary";
const rotulo = "mb-1 block text-xs font-medium text-secondary-text";

export const ContatoFormModal = observer(function ContatoFormModal(props: Props) {
  const {
    open,
    onClose,
    workspaceSlug,
    contact,
    entityId,
    travarEntidade = false,
    nomeInicial,
    telefoneInicial,
    emailInicial,
    onSaved,
  } = props;

  const { entities } = useEntities(workspaceSlug);
  const { types } = useEntityContactTypes(workspaceSlug);

  const [form, setForm] = useState<TFormulario>(() => toFormulario(contact, entityId ?? ""));
  const [salvando, setSalvando] = useState(false);
  const [erroDeSistemas, setErroDeSistemas] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    setErroDeSistemas(undefined);
    setForm(
      buildFormularioInicial({
        contact,
        entityId: entityId ?? "",
        sugestao: { name: nomeInicial, email: emailInicial, phone: telefoneInicial },
      })
    );
  }, [open, contact, entityId, nomeInicial, emailInicial, telefoneInicial]);

  const alterar = <K extends keyof TFormulario>(campo: K, valor: TFormulario[K]) =>
    setForm((atual) => ({ ...atual, [campo]: valor }));

  const salvar = async () => {
    if (!form.name.trim()) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message: "Name is required." });
      return;
    }
    const erroDeTelefone = telefoneInvalido(form.phone);
    if (erroDeTelefone) {
      setToast({ type: TOAST_TYPE.ERROR, title: "Invalid phone", message: erroDeTelefone });
      return;
    }
    setSalvando(true);
    try {
      const payload = buildPayload(form);
      const salvo = contact
        ? await entityContactService.update(workspaceSlug, contact.id, payload)
        : await entityContactService.create(workspaceSlug, payload);
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: contact ? "Saved" : "Registered",
        message: contact ? "Contact updated." : "Contact registered.",
      });
      onSaved(salvo);
      onClose();
    } catch (erro) {
      const message = applyApiFieldErrors(
        erro,
        (path, texto) => path === "project_ids" && setErroDeSistemas(texto),
        "Failed to save the contact."
      );
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(aberto) => {
        if (!aberto) onClose();
      }}
    >
      <Dialog.Panel width={EDialogWidth.LG}>
        <div className="p-6">
          <div className="mb-5 flex items-center justify-between">
            <Dialog.Title>{contact ? "Edit contact" : "New contact"}</Dialog.Title>
            <button
              type="button"
              onClick={onClose}
              className="text-secondary-text rounded p-1 transition-colors hover:bg-surface-2"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className={rotulo}>Name *</label>
              <input
                autoFocus
                value={form.name}
                onChange={(e) => alterar("name", e.target.value)}
                className={campoTexto}
                placeholder="Full name"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={rotulo}>Entity</label>
                <SelectPesquisavel
                  value={form.entity_id}
                  onChange={(valor) => alterar("entity_id", valor)}
                  opcoes={(entities ?? []).map((entidade) => ({
                    value: entidade.id,
                    label: entidade.name,
                    descricao: [entidade.city, entidade.state].filter(Boolean).join("/"),
                  }))}
                  opcaoVazia={{ value: "", label: "No entity" }}
                  disabled={travarEntidade}
                />
              </div>
              <div>
                <label className={rotulo}>Type</label>
                <SelectPesquisavel
                  value={form.type_id}
                  onChange={(valor) => alterar("type_id", valor)}
                  opcoes={types.map((tipo) => ({ value: tipo.id, label: tipo.name }))}
                  opcaoVazia={{ value: "", label: "No type" }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={rotulo}>Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => alterar("email", e.target.value)}
                  className={campoTexto}
                  placeholder="jane@cityhall.gov.br"
                />
              </div>
              <div>
                <label className={rotulo}>Phone</label>
                <input
                  value={form.phone}
                  onChange={(e) => alterar("phone", formatTelefone(e.target.value))}
                  className={campoTexto}
                  placeholder="(67) 99999-0000"
                  inputMode="tel"
                  // 15 = "(67) 99999-0000". The mask already cuts at 11 digits;
                  // this only prevents pasting a huge text.
                  maxLength={15}
                />
                {telefoneInvalido(form.phone) && (
                  <p className="text-danger-text mt-1 text-11">{telefoneInvalido(form.phone)}</p>
                )}
              </div>
            </div>

            <div>
              <label className={rotulo}>Date of birth</label>
              <input
                type="date"
                value={form.birth_date}
                onChange={(e) => alterar("birth_date", e.target.value)}
                className={campoTexto}
              />
            </div>

            <AvisoDeRepetido
              workspaceSlug={workspaceSlug}
              phone={form.phone}
              email={form.email}
              contactId={contact?.id}
            />

            <div>
              <span className={rotulo}>Systems they look after</span>
              <SeletorDeSistemas
                value={form.project_ids}
                onChange={(ids) => {
                  alterar("project_ids", ids);
                  setErroDeSistemas(undefined);
                }}
                error={erroDeSistemas}
              />
            </div>

            <div>
              <label className={rotulo}>Notes</label>
              <textarea
                value={form.notes}
                onChange={(e) => alterar("notes", e.target.value)}
                rows={3}
                className={campoTexto}
                placeholder="Service hours, extension, contact preferences..."
              />
            </div>

            <div className="flex items-center gap-6">
              <label className="text-sm flex items-center gap-2 text-primary">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => alterar("is_active", e.target.checked)}
                  className="accent-accent-primary h-4 w-4 rounded"
                />
                Active
              </label>
              <label className="text-sm flex items-center gap-2 text-primary">
                <input
                  type="checkbox"
                  checked={form.receive_messages}
                  onChange={(e) => alterar("receive_messages", e.target.checked)}
                  className="accent-accent-primary h-4 w-4 rounded"
                />
                Receives messages
              </label>
            </div>
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <Button variant="secondary" size="lg" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="lg" onClick={salvar} loading={salvando}>
              {salvando ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>
      </Dialog.Panel>
    </Dialog>
  );
});
