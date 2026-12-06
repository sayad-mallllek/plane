/**
 * The notice that saves a wasted afternoon.
 *
 * The options on this screen save normally even without AI on the server, and that is
 * where the trap lies: turn everything on, save, go back to the ticket and nothing happens.
 * With no AI address configured (`IA_REQUISITOS_URL`), none of them has
 * any effect, and whoever is configuring needs to know that beforehand, not afterwards.
 */
import { AlertTriangle } from "lucide-react";

export function AvisoServicoDesligado() {
  return (
    <div className="flex items-start gap-3 rounded-md border border-warning-primary/40 bg-warning-subtle p-3">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-primary" />
      <div className="min-w-0">
        <p className="text-sm font-medium text-primary">AI has not been configured on the server yet</p>
        <p className="text-13 text-secondary">
          The options below are saved, but <strong>none of them will take effect</strong> until the server has the
          AI service address. Whoever manages the installation must fill in the{" "}
          <code className="rounded bg-surface-2 px-1 py-0.5 text-11">IA_REQUISITOS_URL</code> variable and restart the application.
          Until then, writing and saving tickets keeps working exactly as it does today.
        </p>
      </div>
    </div>
  );
}
