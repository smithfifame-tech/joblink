import { beforeEach, describe, expect, it, vi } from "vitest";
import { escapeHtml, paymentReceiptEmail, paymentReceivedEmail, type PaymentNotice } from "@/lib/email/templates";

const notice: PaymentNotice = {
  payment_id: "11111111-2222-4333-8444-555555555555",
  receipt_number: "JL-20261204-ABCDEF12",
  amount: 10000,
  commission_amount: 500,
  provider_fee_amount: 150,
  net_amount: 9350,
  paid_at: "2026-12-04T10:00:00Z",
  job_title: "Réparer <script>alert(1)</script> le robinet",
  payer: { first_name: "Awa", email: "awa@example.com" },
  payee: { first_name: "Koffi", last_name: "D.", email: "koffi@example.com" },
};

describe("e-mails JOBLINK", () => {
  it("échappe le HTML des données utilisateur", () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
    const m = paymentReceiptEmail(notice);
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
  });

  it("reçu client : logo, numéro de reçu, montant et lien vers le reçu", () => {
    const m = paymentReceiptEmail(notice);
    expect(m.subject).toContain("JL-20261204-ABCDEF12");
    expect(m.html).toContain("/logos/joblink-192.png");
    expect(m.html).toContain(`/client/payments/${notice.payment_id}`);
    expect(m.text).toContain("10 000 FCFA");
  });

  it("avis travailleur : montant net après commission et frais", () => {
    const m = paymentReceivedEmail(notice);
    expect(m.subject).toContain("9 350 FCFA");
    expect(m.html).toContain("− 500 FCFA");
    expect(m.html).toContain("/worker/earnings");
  });
});

describe("envoi des e-mails de paiement", () => {
  const rpc = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    rpc.mockReset();
    vi.doMock("@/lib/supabase/server-rpc", () => ({ serverRpc: rpc, serverRpcConfigured: () => true }));
  });

  it("ne réserve rien quand aucun transport e-mail n'est configuré", async () => {
    const { sendPaymentEmails } = await import("@/services/payments");
    await sendPaymentEmails(notice.payment_id);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("n'envoie rien si l'envoi a déjà été réservé (une seule fois par paiement)", async () => {
    vi.stubEnv("SMTP_HOST", "smtp.example.com");
    vi.stubEnv("SMTP_USER", "joblink@example.com");
    vi.stubEnv("SMTP_PASS", "x");
    const sendMail = vi.fn();
    vi.doMock("nodemailer", () => ({ createTransport: () => ({ sendMail }) }));
    rpc.mockResolvedValueOnce({ data: notice, error: null }).mockResolvedValueOnce({ data: null, error: null });
    const { sendPaymentEmails } = await import("@/services/payments");
    await sendPaymentEmails(notice.payment_id);
    await sendPaymentEmails(notice.payment_id);
    expect(rpc).toHaveBeenCalledWith("srv_claim_payment_email", { p_payment_id: notice.payment_id });
    expect(sendMail).toHaveBeenCalledTimes(2); // client + travailleur, une seule fois
    expect(sendMail.mock.calls.map((c) => c[0].to)).toEqual(["awa@example.com", "koffi@example.com"]);
    expect(sendMail.mock.calls[0][0].from).toBe("JOBLINK <joblink@example.com>");
  });
});

describe("relais e-mail Supabase", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  it("envoie via la fonction send-email avec la clé serveur quand EMAIL_RELAY=supabase", async () => {
    vi.stubEnv("EMAIL_RELAY", "supabase");
    vi.stubEnv("INTERNAL_RPC_KEY", "k".repeat(40));
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://exemple.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { sendEmail, isEmailConfigured } = await import("@/lib/email/send");
    expect(isEmailConfigured()).toBe(true);
    expect(await sendEmail({ to: "a@b.co", subject: "S", text: "T" })).toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://exemple.supabase.co/functions/v1/send-email");
    expect(JSON.parse(init.body).key).toBe("k".repeat(40));
    vi.unstubAllGlobals();
  });
});
