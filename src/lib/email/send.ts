import "server-only";
import { serverEnv } from "@/lib/env.server";

/**
 * Envoi d'e-mails transactionnels (reçus de paiement, formulaire de contact…).
 *
 * Deux transports, au choix (le premier configuré est utilisé) :
 *  1. SMTP (SMTP_HOST, SMTP_USER, SMTP_PASS…) — ex. Gmail avec un « mot de passe d'application ».
 *     Aucun nom de domaine n'est nécessaire. Les mêmes identifiants servent au SMTP personnalisé
 *     de Supabase Auth (e-mails de confirmation et de réinitialisation, voir docs/DEPLOYMENT.md).
 *  2. Resend (RESEND_API_KEY) — exige un domaine vérifié pour écrire à n'importe quelle adresse.
 *
 * Ne lève jamais d'exception : renvoie false si aucun transport n'est configuré ou si l'envoi échoue.
 */
export type EmailMessage = { to: string; subject: string; text: string; html?: string; replyTo?: string };

export function isEmailConfigured(): boolean {
  return Boolean((serverEnv.smtpHost && serverEnv.smtpUser && serverEnv.smtpPass) || serverEnv.resendApiKey);
}

/** Expéditeur : EMAIL_FROM, sinon « JOBLINK <adresse SMTP> » (Gmail impose l'adresse du compte). */
function sender(): string {
  if (serverEnv.emailFrom) return serverEnv.emailFrom;
  if (serverEnv.smtpUser.includes("@")) return `JOBLINK <${serverEnv.smtpUser}>`;
  return "JOBLINK <no-reply@joblink.bj>";
}

type Transporter = { sendMail(m: Record<string, unknown>): Promise<unknown> };
let smtp: Transporter | null = null;

async function smtpTransport(): Promise<Transporter> {
  if (!smtp) {
    const nodemailer = await import("nodemailer");
    smtp = nodemailer.createTransport({
      host: serverEnv.smtpHost,
      port: serverEnv.smtpPort,
      secure: serverEnv.smtpPort === 465,
      auth: { user: serverEnv.smtpUser, pass: serverEnv.smtpPass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    }) as unknown as Transporter;
  }
  return smtp;
}

export async function sendEmail(msg: EmailMessage): Promise<boolean> {
  if (!msg.to || !msg.to.includes("@")) return false;
  try {
    if (serverEnv.smtpHost && serverEnv.smtpUser && serverEnv.smtpPass) {
      await (await smtpTransport()).sendMail({
        from: sender(),
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        replyTo: msg.replyTo,
      });
      return true;
    }
    if (serverEnv.resendApiKey) {
      const { Resend } = await import("resend");
      const resend = new Resend(serverEnv.resendApiKey);
      const { error } = await resend.emails.send({
        from: sender(),
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        replyTo: msg.replyTo,
      });
      return !error;
    }
    return false;
  } catch (e) {
    console.warn("[email] envoi impossible", { subject: msg.subject, error: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
    return false;
  }
}
