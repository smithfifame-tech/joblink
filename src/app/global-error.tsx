"use client";

import { useEffect } from "react";
import { isNetworkError, recoverFromStaleDeployment, reportClientError } from "@/lib/monitoring/report-client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (recoverFromStaleDeployment(error)) return;
    if (!isNetworkError(error)) reportClientError("global", error);
  }, [error]);
  return (
    <html lang="fr">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100dvh", margin: 0 }}>
        <div style={{ textAlign: "center", padding: 16 }}>
          <h1>JOBLINK est momentanément indisponible</h1>
          <p>Réessayez dans un instant.</p>
          <button onClick={reset} style={{ background: "#16A34A", color: "#fff", border: 0, borderRadius: 8, padding: "10px 16px" }}>Réessayer</button>
        </div>
      </body>
    </html>
  );
}
