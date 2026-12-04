import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { serverRpc } from "@/lib/supabase/server-rpc";
import { serverEnv } from "@/lib/env.server";
import { reconcileStalePayments } from "@/services/payments";

export const dynamic = "force-dynamic";

/**
 * Tâche planifiée quotidienne (Vercel Cron) : rattrapage des paiements restés « en cours »
 * puis application des règles de conservation des données.
 */
export async function GET(req: NextRequest) {
  const expected = `Bearer ${serverEnv.cronSecret}`;
  const got = req.headers.get("authorization") ?? "";
  if (!serverEnv.cronSecret || got.length !== expected.length || !timingSafeEqual(Buffer.from(got), Buffer.from(expected))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const payments = await reconcileStalePayments().catch(() => ({ checked: -1 }));
  const { data, error } = await serverRpc("srv_purge");
  if (error) return NextResponse.json({ error: "failed", payments }, { status: 500 });
  return NextResponse.json({ ok: true, purged: data, payments });
}
