import { publicEnv } from "@/lib/env";
import { formatDateTime, formatXOF } from "@/lib/utils/format";

/**
 * Gabarit des e-mails JOBLINK (logo, couleurs de la marque). HTML à base de tableaux et de styles
 * en ligne : c'est ce que Gmail, Outlook et les clients mobiles affichent de façon fiable.
 * Le même habillage est repris dans supabase/templates/*.html pour les e-mails d'authentification.
 */
const BRAND = { green: "#16A34A", dark: "#14532D", soft: "#F0FDF4", text: "#111827", muted: "#6B7280", border: "#E5E7EB" };

export function escapeHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function emailLayout({ preheader, title, body, cta }: { preheader: string; title: string; body: string; cta?: { label: string; url: string } }): string {
  const site = publicEnv.siteUrl;
  const button = cta
    ? `<tr><td style="padding:8px 32px 8px" align="center"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:${BRAND.green};color:#ffffff;font-weight:700;font-size:15px;padding:14px 28px;border-radius:10px;text-decoration:none">${escapeHtml(cta.label)}</a></td></tr>`
    : "";
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#F3F4F6;font-family:Arial,Helvetica,sans-serif;color:${BRAND.text}">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F4F6;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid ${BRAND.border}">
<tr><td style="background:${BRAND.dark};padding:22px 32px" align="left">
<a href="${site}" style="text-decoration:none;color:#ffffff"><img src="${site}/logos/joblink-192.png" width="44" height="44" alt="JOBLINK" style="vertical-align:middle;border-radius:10px;background:#ffffff;border:0">
<span style="vertical-align:middle;font-size:22px;font-weight:800;letter-spacing:1px;margin-left:10px;color:#ffffff">JOBLINK</span></a>
</td></tr>
<tr><td style="padding:28px 32px 8px"><h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:${BRAND.dark}">${escapeHtml(title)}</h1>${body}</td></tr>
${button}
<tr><td style="padding:24px 32px 28px;border-top:1px solid ${BRAND.border};font-size:12px;line-height:1.6;color:${BRAND.muted}">
JOBLINK — petits travaux et services près de chez vous, au Bénin.<br>
<a href="${site}" style="color:${BRAND.green}">${site.replace(/^https?:\/\//, "")}</a> · <a href="${site}/contact" style="color:${BRAND.green}">Contact</a>
</td></tr>
</table></td></tr></table></body></html>`;
}

function row(label: string, value: string, strong = false): string {
  const w = strong ? "font-weight:700;" : "";
  return `<tr><td style="padding:8px 0;color:${strong ? BRAND.text : BRAND.muted};${w}border-bottom:1px solid ${BRAND.border}">${escapeHtml(label)}</td><td align="right" style="padding:8px 0;${w}border-bottom:1px solid ${BRAND.border}">${escapeHtml(value)}</td></tr>`;
}

export interface PaymentNotice {
  payment_id: string;
  receipt_number: string | null;
  amount: number;
  commission_amount: number;
  provider_fee_amount: number;
  net_amount: number;
  paid_at: string | null;
  job_title: string | null;
  payer: { first_name: string | null; email: string | null };
  payee: { first_name: string | null; last_name: string | null; email: string | null };
}

/** Reçu envoyé au client après confirmation du paiement par le prestataire. */
export function paymentReceiptEmail(n: PaymentNotice) {
  const site = publicEnv.siteUrl;
  const job = n.job_title ?? "Mission";
  const worker = [n.payee.first_name, n.payee.last_name].filter(Boolean).join(" ") || "le prestataire";
  const subject = `Reçu ${n.receipt_number ?? ""} — paiement confirmé`.replace("  ", " ");
  const body = `<p style="margin:0 0 16px;font-size:15px;line-height:1.6">Bonjour ${escapeHtml(n.payer.first_name ?? "")},<br>votre paiement pour la mission <strong>« ${escapeHtml(job)} »</strong> réalisée par ${escapeHtml(worker)} est confirmé. Merci de votre confiance !</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:0 0 16px">
${row("N° de reçu", n.receipt_number ?? "—")}
${row("Date", formatDateTime(n.paid_at))}
${row("Montant payé", formatXOF(n.amount), true)}
</table>
<p style="margin:0 0 8px;font-size:13px;color:${BRAND.muted}">Le reçu détaillé est disponible et imprimable dans votre espace client.</p>`;
  return {
    subject,
    html: emailLayout({ preheader: `Paiement de ${formatXOF(n.amount)} confirmé`, title: "Paiement confirmé", body, cta: { label: "Voir mon reçu", url: `${site}/client/payments/${n.payment_id}` } }),
    text: `Paiement confirmé — ${job}\nN° de reçu : ${n.receipt_number ?? "—"}\nMontant payé : ${formatXOF(n.amount)}\nReçu : ${site}/client/payments/${n.payment_id}\n\nJOBLINK`,
  };
}

/** Avis envoyé au travailleur : la mission est payée, montant net qui lui revient. */
export function paymentReceivedEmail(n: PaymentNotice) {
  const site = publicEnv.siteUrl;
  const job = n.job_title ?? "Mission";
  const body = `<p style="margin:0 0 16px;font-size:15px;line-height:1.6">Bonne nouvelle ${escapeHtml(n.payee.first_name ?? "")} ! Le client a payé la mission <strong>« ${escapeHtml(job)} »</strong>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:0 0 16px">
${row("Montant de la mission", formatXOF(n.amount))}
${row("Commission JOBLINK", `− ${formatXOF(n.commission_amount)}`)}
${n.provider_fee_amount > 0 ? row("Frais Mobile Money", `− ${formatXOF(n.provider_fee_amount)}`) : ""}
${row("Vous recevez", formatXOF(n.net_amount), true)}
</table>
<p style="margin:0 0 8px;font-size:13px;color:${BRAND.muted}">Le versement est envoyé sur votre numéro Mobile Money. Suivez son état dans « Mes gains ».</p>`;
  return {
    subject: `Mission payée : ${formatXOF(n.net_amount)} pour vous`,
    html: emailLayout({ preheader: `« ${job} » est payée`, title: "Votre mission est payée", body, cta: { label: "Voir mes gains", url: `${site}/worker/earnings` } }),
    text: `La mission « ${job} » est payée.\nVous recevez : ${formatXOF(n.net_amount)} (après commission et frais).\nSuivi : ${site}/worker/earnings\n\nJOBLINK`,
  };
}
