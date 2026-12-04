// Relais d'envoi d'e-mails JOBLINK (reçus de paiement, formulaire de contact).
//
// Le mot de passe SMTP (mot de passe d'application Gmail) est un secret de la fonction (SMTP_PASS),
// saisi par le propriétaire dans le tableau de bord Supabase : il n'est jamais stocké dans Vercel
// ni dans le code. Seul le serveur JOBLINK peut appeler ce relais : la clé serveur interne
// (INTERNAL_RPC_KEY) est vérifiée par la base (srv_check_rate_limit), qui limite aussi le débit.
import nodemailer from "npm:nodemailer@6.9.16";

const SMTP_HOST = Deno.env.get("SMTP_HOST") ?? "smtp.gmail.com";
const SMTP_PORT = Number(Deno.env.get("SMTP_PORT") ?? 465); // 25 et 587 sont bloqués dans les Edge Functions
const SMTP_USER = Deno.env.get("SMTP_USER") ?? "smithfifame@gmail.com";
const SMTP_PASS = Deno.env.get("SMTP_PASS") ?? "";
const FROM = Deno.env.get("EMAIL_FROM") ?? `JOBLINK <${SMTP_USER}>`;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (!SMTP_PASS) return json(503, { error: "smtp_not_configured" });

  let body: { key?: unknown; to?: unknown; subject?: unknown; text?: unknown; html?: unknown; replyTo?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }
  const key = typeof body.key === "string" ? body.key : "";
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.slice(0, 200) : "";
  const text = typeof body.text === "string" ? body.text.slice(0, 20000) : "";
  const html = typeof body.html === "string" ? body.html.slice(0, 100000) : undefined;
  const replyTo = typeof body.replyTo === "string" && EMAIL_RE.test(body.replyTo) ? body.replyTo : undefined;
  if (key.length < 32 || !EMAIL_RE.test(to) || !subject || !text) return json(400, { error: "invalid_request" });

  // Authentification par la base : clé serveur interne + limitation à 300 e-mails/heure.
  const auth = await fetch(`${SUPABASE_URL}/rest/v1/rpc/srv_check_rate_limit`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_key: key, p_bucket: "email-relay", p_max: 300, p_window_seconds: 3600 }),
  });
  if (!auth.ok) return json(403, { error: "forbidden" });
  if ((await auth.json()) !== true) return json(429, { error: "rate_limited" });

  try {
    transport ??= nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
    await transport.sendMail({ from: FROM, to, subject, text, html, replyTo });
    return json(200, { sent: true });
  } catch (e) {
    console.error("[send-email] échec SMTP", e instanceof Error ? e.message.slice(0, 200) : "unknown");
    return json(502, { error: "smtp_failed" });
  }
});
