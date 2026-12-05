"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isNetworkError, recoverFromStaleDeployment, reportClientError } from "@/lib/monitoring/report-client";

/** Erreur inattendue ou réseau : message clair, sans détail technique exposé. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const network = isNetworkError(error);

  useEffect(() => {
    if (recoverFromStaleDeployment(error)) return;
    console.error(error);
    // Une coupure de connexion du visiteur n'est pas un bug du site : pas d'incident, reprise automatique.
    if (!network) reportClientError("page", error);
  }, [error, network]);

  useEffect(() => {
    if (!network) return;
    const retry = () => {
      router.refresh();
      reset();
    };
    window.addEventListener("online", retry);
    const id = window.setInterval(() => {
      if (navigator.onLine) retry();
    }, 15_000);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(id);
    };
  }, [network, reset, router]);

  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <WifiOff className="size-10 text-muted-foreground" />
      <h1 className="text-2xl font-semibold">{network ? "Connexion interrompue" : "Un problème est survenu"}</h1>
      <p className="text-sm text-muted-foreground">
        {network
          ? "Votre connexion internet semble coupée. La page se rechargera toute seule dès qu'elle revient."
          : `Vérifiez votre connexion internet puis réessayez. Si le problème persiste, contactez le support${error.digest ? ` (réf. ${error.digest})` : ""}.`}
      </p>
      <Button
        onClick={() => {
          router.refresh();
          reset();
        }}
      >
        <RefreshCw /> Réessayer
      </Button>
    </main>
  );
}
