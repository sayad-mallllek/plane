/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

"use client";

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
// plane imports
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Input } from "@plane/ui";
// components
import { NotAuthorizedView } from "@/components/auth-screens/not-authorized-view";
import { SelectPesquisavel } from "@/components/common/select-pesquisavel";
import { PageHead } from "@/components/core/page-title";
import { SettingsContentWrapper } from "@/components/settings/content-wrapper";
import { SettingsHeading } from "@/components/settings/heading";
// helpers
import { applyApiFieldErrors } from "@/helpers/api-field-errors.helper";
// hooks
import { useWorkspace } from "@/hooks/store/use-workspace";
import { useUserPermissions } from "@/hooks/store/user";
import { useEmailConfig } from "@/hooks/use-email-config";
import { useMyWorkspaceActions } from "@/hooks/use-workflow-role";
// services
import emailConfigService, { type TEmailConfig, type TSmtpSecurity } from "@/services/email-config.service";
// local imports
import { EmailWorkspaceSettingsHeader } from "./header";

type TEmailForm = {
  host: string;
  port: string;
  username: string;
  password: string;
  from_address: string;
  from_name: string;
  security: TSmtpSecurity;
};

const SECURITY_OPTIONS: { value: TSmtpSecurity; label: string }[] = [
  { value: "starttls", label: "STARTTLS (port 587)" },
  { value: "ssl", label: "SSL/TLS (port 465)" },
  { value: "none", label: "No encryption" },
];

// Current status, in one sentence for the administrator.
const ORIGIN_LABELS: Record<TEmailConfig["origin"], string> = {
  instance: "Sending uses the configuration on this screen.",
  env: "Sending uses the server configuration. Save here to replace it.",
  none: "Email sending is off. Fill in the details below to turn it on.",
};

type TTextFieldConfig = {
  name: Exclude<keyof TEmailForm, "security">;
  label: string;
  type?: "text" | "password" | "email" | "number";
  placeholder?: string;
};

const TEXT_FIELDS: TTextFieldConfig[] = [
  { name: "host", label: "SMTP server", placeholder: "smtp.company.com" },
  { name: "port", label: "Port", type: "number", placeholder: "587" },
  { name: "username", label: "Username", placeholder: "Email account username" },
  { name: "password", label: "Password", type: "password" },
  { name: "from_address", label: "Sender email", type: "email", placeholder: "no-reply@company.com" },
  { name: "from_name", label: "Sender name", placeholder: "Support" },
];

function buildFormValues(config?: TEmailConfig): TEmailForm {
  return {
    host: config?.host ?? "",
    port: String(config?.port ?? 587),
    username: config?.username ?? "",
    password: "",
    from_address: config?.from_address ?? "",
    from_name: config?.from_name ?? "",
    security: config?.security ?? "starttls",
  };
}

function EmailSettingsPage() {
  const { workspaceSlug } = useParams();
  const slug = workspaceSlug?.toString() ?? "";
  const { workspaceUserInfo } = useUserPermissions();
  const { can, isLoading: isLoadingActions } = useMyWorkspaceActions(slug);
  const { currentWorkspace } = useWorkspace();
  const { t } = useTranslation();
  const canManageWorkspaceSettings = can("workspace.settings");
  const { config, isLoading, refetch } = useEmailConfig(slug, canManageWorkspaceSettings);
  const [isTesting, setIsTesting] = useState(false);

  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<TEmailForm>({ defaultValues: buildFormValues() });

  useEffect(() => {
    if (config) reset(buildFormValues(config));
  }, [config, reset]);

  if (workspaceUserInfo && !isLoadingActions && !canManageWorkspaceSettings)
    return <NotAuthorizedView section="settings" className="h-auto" />;

  const onSubmit = async (form: TEmailForm) => {
    try {
      await emailConfigService.save(slug, {
        ...form,
        port: Number(form.port),
        // A blank password keeps the saved one.
        password: form.password || undefined,
      });
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Saved", message: "Email configuration updated." });
      await refetch();
    } catch (error) {
      const message = applyApiFieldErrors(
        error,
        (path, text) => setError(path as keyof TEmailForm, { message: text }),
        "Could not save."
      );
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message });
    }
  };

  const onSendTest = async () => {
    setIsTesting(true);
    try {
      const result = await emailConfigService.sendTest(slug);
      setToast({ type: TOAST_TYPE.SUCCESS, title: "Sent", message: result.detail });
    } catch (error) {
      const message = (error as { detail?: string })?.detail ?? "Could not send the test email.";
      setToast({ type: TOAST_TYPE.ERROR, title: "Error", message });
    } finally {
      setIsTesting(false);
    }
  };

  const title = t("workspace_settings.settings.email.title");

  return (
    <SettingsContentWrapper header={<EmailWorkspaceSettingsHeader />} hugging>
      <PageHead title={currentWorkspace?.name ? `${currentWorkspace.name} - ${title}` : undefined} />
      <SettingsHeading
        title={title}
        description="Server used to send the system emails, such as the new password link."
      />

      {isLoading ? (
        <div className="text-sm py-6 text-secondary">Loading…</div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="flex max-w-2xl flex-col gap-4 py-2">
          {config && (
            <p className="rounded-md border border-subtle px-3 py-2 text-13 text-secondary">
              {ORIGIN_LABELS[config.origin]}
            </p>
          )}

          {TEXT_FIELDS.map((field) => (
            <div key={field.name}>
              <label htmlFor={`smtp-${field.name}`} className="text-sm mb-1 block font-medium text-secondary">
                {field.label}
              </label>
              <Controller
                control={control}
                name={field.name}
                render={({ field: { value, onChange, ref } }) => (
                  <Input
                    id={`smtp-${field.name}`}
                    type={field.type ?? "text"}
                    value={value}
                    onChange={onChange}
                    ref={ref}
                    hasError={Boolean(errors[field.name])}
                    placeholder={
                      field.name === "password" && config?.has_password
                        ? "Keeps the current password if left blank"
                        : field.placeholder
                    }
                    className="w-full"
                  />
                )}
              />
              {errors[field.name] && <span className="text-11 text-danger-primary">{errors[field.name]?.message}</span>}
            </div>
          ))}

          <div>
            <span className="text-sm mb-1 block font-medium text-secondary">Security</span>
            <Controller
              control={control}
              name="security"
              render={({ field: { value, onChange } }) => (
                <SelectPesquisavel value={value} onChange={onChange} opcoes={SECURITY_OPTIONS} />
              )}
            />
          </div>

          <div className="flex gap-2">
            <Button variant="primary" size="sm" type="submit" loading={isSubmitting}>
              {isSubmitting ? "Saving…" : "Save"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={onSendTest}
              loading={isTesting}
              disabled={!config?.is_configured}
            >
              Send test email
            </Button>
          </div>
        </form>
      )}
    </SettingsContentWrapper>
  );
}

export default observer(EmailSettingsPage);
