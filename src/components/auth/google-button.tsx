"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { publicEnv } from "@/lib/env";
import { cn } from "@/lib/utils";

function GoogleG({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden className={className}>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

type GsiCredential = { credential?: string };
type Gsi = {
  accounts: {
    id: {
      initialize(cfg: Record<string, unknown>): void;
      renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
      cancel(): void;
    };
  };
};
declare global {
  interface Window {
    google?: Gsi;
  }
}

const GSI_SRC = "https://accounts.google.com/gsi/client";
let gsiPromise: Promise<Gsi> | null = null;
function loadGsi(): Promise<Gsi> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  gsiPromise ??= new Promise<Gsi>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = GSI_SRC;
    s.async = true;
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google) : reject(new Error("gsi")));
    s.onerror = () => {
      gsiPromise = null;
      reject(new Error("gsi"));
    };
    document.head.appendChild(s);
  });
  return gsiPromise;
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function safeNextPath(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/account";
}

/**
 * Connexion / inscription avec Google.
 * - Si l'ID client Google est configuré (NEXT_PUBLIC_GOOGLE_CLIENT_ID) : bouton officiel Google Identity Services,
 *   le jeton d'identité Google est vérifié par Supabase (signInWithIdToken + nonce). Aucun code secret Google
 *   n'intervient, ce qui évite toute panne liée au « Client Secret » côté Supabase.
 * - Sinon : flux OAuth classique de Supabase (redirection).
 * Le compte créé reste « incomplet » tant que l'utilisateur n'a pas choisi son rôle, renseigné téléphone et ville
 * et accepté les CGU (page /onboarding).
 */
export function GoogleButton({ enabled, label = "Continuer avec Google", className }: { enabled: boolean; label?: string; className?: string }) {
  const clientId = publicEnv.googleClientId;
  if (enabled && clientId) return <GoogleIdentityButton clientId={clientId} signup={/inscri/i.test(label)} className={className} />;
  return <GoogleOAuthButton enabled={enabled} label={label} className={className} />;
}

function GoogleIdentityButton({ clientId, signup, className }: { clientId: string; signup: boolean; className?: string }) {
  const sp = useSearchParams();
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "signing" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    const next = safeNextPath(sp.get("next"));
    (async () => {
      try {
        const gsi = await loadGsi();
        const raw = crypto.getRandomValues(new Uint8Array(32)).reduce((s, b) => s + b.toString(16).padStart(2, "0"), "");
        const hashed = await sha256Hex(raw);
        if (cancelled || !box.current) return;
        gsi.accounts.id.initialize({
          client_id: clientId,
          nonce: hashed,
          ux_mode: "popup",
          context: signup ? "signup" : "signin",
          itp_support: true,
          use_fedcm_for_button: true,
          callback: async ({ credential }: GsiCredential) => {
            if (!credential) return;
            setState("signing");
            const { error } = await getSupabaseBrowserClient().auth.signInWithIdToken({ provider: "google", token: credential, nonce: raw });
            if (error) {
              console.warn("[google] signInWithIdToken", error.message);
              setState("ready");
              toast.error("La connexion avec Google n'a pas abouti. Réessayez ou utilisez votre e-mail.");
              return;
            }
            // Navigation complète : le serveur lit la nouvelle session et oriente vers /onboarding si le profil est incomplet
            window.location.assign(`${next}${next.includes("?") ? "&" : "?"}welcome=1`);
          },
        });
        const width = Math.min(400, Math.max(200, Math.round(box.current.getBoundingClientRect().width)));
        gsi.accounts.id.renderButton(box.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          shape: "rectangular",
          text: signup ? "signup_with" : "continue_with",
          logo_alignment: "center",
          locale: "fr",
          width,
        });
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
      window.google?.accounts?.id?.cancel();
    };
  }, [clientId, signup, sp]);

  return (
    <div className={className}>
      <div className="relative flex min-h-12 w-full items-center justify-center">
        <div ref={box} className={cn("flex w-full justify-center", state === "signing" && "pointer-events-none opacity-40")} />
        {(state === "loading" || state === "signing") && (
          <span className="absolute inset-0 flex items-center justify-center gap-2 rounded-xl border bg-white text-sm font-semibold text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-primary" />
            {state === "signing" ? "Connexion en cours…" : "Chargement de Google…"}
          </span>
        )}
      </div>
      {state === "error" && (
        <p className="mt-1.5 text-center text-xs text-muted-foreground">Google est inaccessible pour le moment. Utilisez votre e-mail ci-dessous.</p>
      )}
    </div>
  );
}

function GoogleOAuthButton({ enabled, label, className }: { enabled: boolean; label: string; className?: string }) {
  const sp = useSearchParams();
  const [loading, setLoading] = useState(false);

  async function go() {
    if (!enabled || loading) return;
    setLoading(true);
    const redirectTo = `${window.location.origin}/auth/confirm?next=${encodeURIComponent(safeNextPath(sp.get("next")))}`;
    const { error } = await getSupabaseBrowserClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, queryParams: { prompt: "select_account" } },
    });
    if (error) {
      setLoading(false);
      toast.error("Connexion Google indisponible pour le moment. Utilisez votre e-mail.");
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={go}
        disabled={!enabled || loading}
        aria-describedby={!enabled ? "google-soon" : undefined}
        className={cn(
          "group relative flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-border bg-white text-[15px] font-semibold text-foreground shadow-[var(--shadow-soft)] transition-all duration-300",
          enabled ? "hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[var(--shadow-lift)] active:translate-y-0" : "cursor-not-allowed opacity-60",
        )}
      >
        {loading ? <Loader2 className="size-5 animate-spin text-primary" /> : <GoogleG className="size-5 transition-transform duration-300 group-hover:scale-110" />}
        {loading ? "Redirection vers Google…" : label}
      </button>
      {!enabled && (
        <p id="google-soon" className="mt-1.5 text-center text-xs text-muted-foreground">
          Connexion Google bientôt disponible.
        </p>
      )}
    </div>
  );
}

export function AuthDivider({ children = "ou avec votre e-mail" }: { children?: React.ReactNode }) {
  return (
    <div className="my-6 flex items-center gap-3 text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
