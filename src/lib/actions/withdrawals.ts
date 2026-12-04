"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { serverRpc } from "@/lib/supabase/server-rpc";
import { getAdapter } from "@/lib/payments/registry";
import { saspayAutoPayoutAvailable } from "@/lib/payments/adapters/saspay";
import { detectNetwork, formatBeninPhone, isMobileNetwork, NETWORK_LABEL, toBeninMsisdn } from "@/lib/payments/mobile-money";
import { rateLimit } from "@/lib/security/rate-limit";
import { fail, type ActionResult } from "@/lib/errors";
import { formatXOF } from "@/lib/utils/format";
import type { Payment, Profile } from "@/types/db";
import { authed } from "./_helpers";

const ERRORS: Record<string, string> = {
  NOTHING_TO_WITHDRAW: "Aucun montant disponible pour le moment.",
  INVALID_PHONE: "Numéro Mobile Money invalide (ex. 01 97 00 00 00).",
  INVALID_NETWORK: "Choisissez l'opérateur du numéro (MTN, Moov ou Celtiis).",
  ACCOUNT_SUSPENDED: "Compte suspendu : retrait impossible. Contactez le support JOBLINK.",
};

export type WithdrawalResult = { amount: number; phone: string; network: string; mode: "sent" | "queued" | "partial" };

/**
 * Retrait des gains disponibles vers le numéro Mobile Money choisi par le travailleur.
 * Le montant est calculé en base (jamais transmis par le navigateur). Si les versements automatiques
 * SasPay sont actifs, le transfert part aussitôt ; sinon la demande est traitée depuis le tableau de bord.
 */
export async function requestWithdrawalAction(input: { phone: string; network?: string; label?: string }): Promise<ActionResult<WithdrawalResult>> {
  const parsed = z.object({ phone: z.string().max(30), network: z.string().max(20).optional(), label: z.string().max(40).optional() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Vérifiez le numéro saisi." };
  const phone = toBeninMsisdn(parsed.data.phone);
  if (!phone) return { ok: false, error: ERRORS.INVALID_PHONE! };
  const network = isMobileNetwork(parsed.data.network) ? parsed.data.network : detectNetwork(phone);
  if (!network) return { ok: false, error: ERRORS.INVALID_NETWORK! };

  try {
    const { supabase, user } = await authed();
    if (!user) return { ok: false, error: "Votre session a expiré. Reconnectez-vous." };
    if (!(await rateLimit("withdrawal", user.id, 5, 3600))) return { ok: false, error: "Trop de demandes de retrait. Réessayez dans une heure." };

    const { data, error } = await supabase.rpc("request_withdrawal", { p_phone: phone, p_network: network, p_label: parsed.data.label?.trim() || null });
    if (error) {
      const key = Object.keys(ERRORS).find((k) => error.message.includes(k));
      return key ? { ok: false, error: ERRORS[key]! } : fail(error);
    }
    const res = data as { amount: number; payment_ids: string[] };
    let mode: WithdrawalResult["mode"] = "queued";

    if (saspayAutoPayoutAvailable()) {
      const [{ data: payments }, { data: profile }] = await Promise.all([
        supabase.from("payments").select("id, net_amount, payout_status").in("id", res.payment_ids),
        supabase.from("profiles").select("first_name, last_name, email").eq("id", user.id).single<Pick<Profile, "first_name" | "last_name" | "email">>(),
      ]);
      const adapter = getAdapter("saspay");
      let sent = 0;
      for (const p of (payments ?? []) as Pick<Payment, "id" | "net_amount" | "payout_status">[]) {
        if (p.payout_status === "completed") continue;
        try {
          const r = await adapter.createPayout!({
            paymentId: p.id,
            amount: Number(p.net_amount),
            network,
            recipient: { firstName: profile?.first_name ?? "", lastName: profile?.last_name ?? "", email: profile?.email ?? "", phone },
          });
          await serverRpc("srv_record_payout", { p_payment_id: p.id, p_success: r.success, p_reference: `SasPay ${r.reference}` });
          if (r.success) sent++;
        } catch (e) {
          // Rien n'est parti (refus avant envoi, relais injoignable…) : la demande reste en attente, traitée manuellement.
          console.warn("[withdrawal] versement automatique impossible", e instanceof Error ? e.message.slice(0, 160) : "unknown");
        }
      }
      mode = sent === res.payment_ids.length ? "sent" : sent > 0 ? "partial" : "queued";
    }

    revalidatePath("/worker/earnings");
    revalidatePath("/worker/dashboard");
    const where = `${NETWORK_LABEL[network]} ${formatBeninPhone(phone)}`;
    const message =
      mode === "sent"
        ? `${formatXOF(res.amount)} envoyés sur votre ${where}. Validez si votre téléphone le demande.`
        : mode === "partial"
          ? `Une partie du retrait est envoyée sur votre ${where} ; le reste est traité sous 24 h.`
          : `Retrait de ${formatXOF(res.amount)} demandé vers votre ${where}. Il est traité sous 24 h (jours ouvrés).`;
    return { ok: true, data: { amount: res.amount, phone, network, mode }, message };
  } catch (e) {
    return fail(e);
  }
}

export async function deletePayoutMethodAction(id: string) {
  if (!z.string().uuid().safeParse(id).success) return { ok: false as const, error: "Numéro introuvable." };
  try {
    const { supabase, user } = await authed();
    if (!user) return { ok: false as const, error: "Votre session a expiré." };
    const { error } = await supabase.from("payout_methods").delete().eq("id", id).eq("user_id", user.id);
    if (error) return fail(error);
    revalidatePath("/worker/earnings");
    return { ok: true as const, data: undefined, message: "Numéro supprimé." };
  } catch (e) {
    return fail(e);
  }
}
