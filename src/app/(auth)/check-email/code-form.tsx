"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { verifyEmailCodeAction } from "@/lib/actions/auth";

/** Saisie du code reçu dans l'e-mail de confirmation (alternative au bouton du message). */
export function CodeForm({ email, next }: { email: string; next?: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await verifyEmailCodeAction({ email, code, next });
    if (!res.ok) {
      setLoading(false);
      setError(res.error);
      return;
    }
    toast.success("Adresse e-mail confirmée. Bienvenue sur JOBLINK !");
    router.replace(res.data.redirectTo);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-6 rounded-2xl border bg-accent/40 p-4 text-left">
      <label htmlFor="otp" className="text-sm font-semibold">Vous avez reçu un code ?</label>
      <p className="mt-0.5 text-xs text-muted-foreground">Saisissez le code à 6 chiffres indiqué dans l&apos;e-mail JOBLINK.</p>
      <div className="mt-3 flex gap-2">
        <Input
          id="otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]*"
          maxLength={12}
          placeholder="123456"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "otp-error" : undefined}
          className="text-center text-lg font-bold tracking-[0.3em]"
        />
        <Button type="submit" loading={loading} disabled={code.replace(/\s/g, "").length < 6}>Valider</Button>
      </div>
      {error && <p id="otp-error" role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    </form>
  );
}
