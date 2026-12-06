/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { X } from "lucide-react";
// plane imports
import { Button } from "@plane/propel/button";
import { Dialog, EDialogWidth } from "@plane/propel/dialog";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// services
import portalContasService from "@/services/portal-contas.service";
// local imports
import type { TPortalConta } from "./portal-conta-rules";

type Props = {
  workspaceSlug: string;
  conta: TPortalConta | null;
  /** Is SMTP configured? Without it, only the temporary password. */
  emailLigado: boolean;
  onClose: () => void;
};

/**
 * Reset the portal account password: link by email (when SMTP exists) or
 * temporary password, shown only once for the administrator to pass on.
 */
export function PortalSenhaModal({ workspaceSlug, conta, emailLigado, onClose }: Props) {
  const [enviando, setEnviando] = useState<"email" | "provisoria" | null>(null);
  const [provisoria, setProvisoria] = useState<string | null>(null);

  // The temporary password leaves the screen along with the dialog: it does not appear again.
  const close = () => {
    setProvisoria(null);
    onClose();
  };

  const reset = async (modo: "email" | "provisoria") => {
    if (!conta) return;
    setEnviando(modo);
    try {
      const resultado = await portalContasService.resetPassword(workspaceSlug, conta.id, modo);
      if (resultado.mode === "provisoria") {
        setProvisoria(resultado.password);
        return;
      }
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Sent", message: resultado.detail });
      close();
    } catch (error) {
      const message = (error as { detail?: string })?.detail ?? "Could not reset the password.";
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message });
    } finally {
      setEnviando(null);
    }
  };

  const copy = async () => {
    if (!provisoria) return;
    await navigator.clipboard.writeText(provisoria).catch(() => undefined);
    setToast({ type: TOAST_TYPE.SUCCESS, title: "Copied", message: "Password copied." });
  };

  return (
    <Dialog open={Boolean(conta)} onOpenChange={(valor) => !valor && close()}>
      <Dialog.Panel width={EDialogWidth.LG}>
        <div className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title>Reset password</Dialog.Title>
            <button type="button" onClick={close} className="rounded p-1 text-secondary hover:bg-surface-2">
              <X className="h-4 w-4" />
            </button>
          </div>

          {provisoria ? (
            <div className="space-y-3">
              <p className="text-13 text-secondary">
                Temporary password for {conta?.name}. It will not appear again: pass it on to the customer now.
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded border border-subtle bg-surface-2 px-3 py-2 text-14">{provisoria}</code>
                <Button variant="secondary" size="sm" onClick={copy}>
                  Copy
                </Button>
              </div>
              <div className="flex justify-end">
                <Button variant="primary" size="lg" onClick={close}>
                  Done
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-13 text-secondary">
                {conta?.name} ({conta?.email}). Open sessions end when the password changes.
              </p>
              {!emailLigado && (
                <p className="rounded border border-subtle px-3 py-2 text-12 text-tertiary">
                  Email sending is not configured. Generate a temporary password.
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => reset("provisoria")}
                  loading={enviando === "provisoria"}
                >
                  Generate temporary password
                </Button>
                <Button
                  variant="primary"
                  size="lg"
                  onClick={() => reset("email")}
                  loading={enviando === "email"}
                  disabled={!emailLigado}
                >
                  Send link by email
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog.Panel>
    </Dialog>
  );
}
