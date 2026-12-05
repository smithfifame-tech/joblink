import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/validations/auth";

/**
 * Point d'arrivée des liens e-mail Supabase (confirmation d'inscription, réinitialisation).
 * Gère le format token_hash (recommandé pour le SSR) et le format PKCE (?code=).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const next = safeNext(searchParams.get("next")) ?? "/account";
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const supabase = await getSupabaseServerClient();

  // Erreur renvoyée par Supabase (lien expiré, refus de Google…)
  const err = `${searchParams.get("error") ?? ""} ${searchParams.get("error_description") ?? ""}`.trim();
  if (err) {
    // Échec de la connexion Google (refus, configuration) ≠ lien e-mail expiré : message adapté
    const oauth = /external|oauth|provider|access_denied|server_error|exchange/i.test(err);
    console.warn("[auth/confirm] erreur renvoyée par Supabase", err.slice(0, 200));
    return NextResponse.redirect(`${origin}/login?error=${oauth ? "oauth" : "link"}`);
  }

  let ok = false;
  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    ok = !error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
    if (!ok) {
      // Lien de confirmation ouvert dans un autre navigateur que celui de l'inscription :
      // l'adresse est bien confirmée par Supabase, il suffit de se connecter.
      return NextResponse.redirect(`${origin}/login?confirmed=1&next=${encodeURIComponent(next)}`);
    }
  }
  if (!ok) return NextResponse.redirect(`${origin}/login?error=link`);
  const dest = type === "recovery" ? "/reset-password" : next;
  // Petit signal de bienvenue affiché par le site après la confirmation
  const url = new URL(`${origin}${dest}`);
  if (type !== "recovery") url.searchParams.set("welcome", "1");
  return NextResponse.redirect(url);
}
