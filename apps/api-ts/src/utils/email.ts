// Single point for sending e-mail. Reads the instance SMTP configuration (or the
// SMTP_* variables), builds the message from the default template and delivers via the
// transport chosen in EMAIL_TRANSPORT.

import prisma from "@db";
import { resolveSmtpConfig, type ResolvedSmtp, type SmtpConfig } from "@utils/email-config";
import { buildEmail, type EmailContent } from "@utils/email-template";
import { createEmailTransport } from "@utils/email-transport";

export class SmtpNotConfiguredError extends Error {
  constructor() {
    super("E-mail sending is not configured.");
  }
}

export async function readInstanceSmtp(): Promise<SmtpConfig | null> {
  const instance = await prisma.instance.findFirst({ select: { configurations: true } });
  return ((instance?.configurations as any)?.smtp ?? null) as SmtpConfig | null;
}

export async function resolveCurrentSmtp(): Promise<ResolvedSmtp> {
  return resolveSmtpConfig(await readInstanceSmtp(), process.env);
}

export async function isEmailEnabled(): Promise<boolean> {
  return (await resolveCurrentSmtp()).origin !== "none";
}

/** Sends, or throws `SmtpNotConfiguredError` when there is no SMTP. */
export async function sendEmail(to: string, content: EmailContent): Promise<void> {
  const { origin, config } = await resolveCurrentSmtp();
  if (origin === "none") throw new SmtpNotConfiguredError();
  const email = buildEmail(content);
  await createEmailTransport(process.env.EMAIL_TRANSPORT).send({ to, ...email }, config);
}

/** Public address of the web app, used in e-mail links. */
export function readAppBaseUrl(): string {
  return (process.env.APP_BASE_URL ?? process.env.WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
