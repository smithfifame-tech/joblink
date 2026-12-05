/** Envoie (sans bloquer) une erreur survenue dans le navigateur au tableau de bord propriétaire. */
export function reportClientError(kind: "page" | "global", error: Error & { digest?: string }) {
  try {
    const body = JSON.stringify({
      kind,
      message: String(error?.message || "Erreur inconnue").slice(0, 500),
      digest: error?.digest?.slice(0, 100),
      path: window.location.pathname.slice(0, 300),
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/incidents", new Blob([body], { type: "application/json" }));
    } else {
      void fetch("/api/incidents", { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } });
    }
  } catch {
    /* jamais bloquant */
  }
}

/**
 * Après une mise en ligne, un onglet resté ouvert réclame d'anciens fichiers JavaScript qui n'existent plus
 * (« Loading chunk … failed »). Ce n'est pas un bug : recharger la page récupère la nouvelle version.
 * Renvoie true si la page va être rechargée (une seule fois par minute pour éviter toute boucle).
 */
export function recoverFromStaleDeployment(error: Error | null | undefined): boolean {
  const msg = `${error?.name ?? ""} ${error?.message ?? ""}`;
  if (!/ChunkLoadError|Loading chunk [\w-]+ failed|Loading CSS chunk|Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(msg)) return false;
  try {
    const key = "joblink:chunk-reload";
    const last = Number(sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    /* stockage indisponible : on recharge quand même une fois */
  }
  window.location.reload();
  return true;
}

/** Coupure ou instabilité du réseau côté visiteur (pas un bug du site). */
export function isNetworkError(error: Error | null | undefined): boolean {
  const msg = `${error?.name ?? ""} ${error?.message ?? ""}`;
  return /network ?error|failed to fetch|load failed|networkerror|fetch failed|err_internet_disconnected|the internet connection appears to be offline/i.test(msg);
}
