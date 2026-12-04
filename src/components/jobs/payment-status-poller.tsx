"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/**
 * Au retour de la page de paiement Mobile Money : la confirmation de l'opérateur peut prendre
 * quelques secondes. On rafraîchit la page (rendu serveur + revérification auprès du prestataire)
 * toutes les 5 s pendant 3 minutes au plus, jusqu'à ce que le statut change.
 */
export function PaymentStatusPoller({ intervalMs = 5000, maxTries = 36 }: { intervalMs?: number; maxTries?: number }) {
  const router = useRouter();
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (tries >= maxTries) return;
    const t = setTimeout(() => {
      router.refresh();
      setTries((n) => n + 1);
    }, intervalMs);
    return () => clearTimeout(t);
  }, [tries, maxTries, intervalMs, router]);

  if (tries >= maxTries) {
    return <span className="text-sm">Toujours en attente. Validez le paiement sur votre téléphone, puis actualisez la page.</span>;
  }
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      Confirmation en cours par l&apos;opérateur Mobile Money… Validez la demande sur votre téléphone si ce n&apos;est pas déjà fait.
    </span>
  );
}
