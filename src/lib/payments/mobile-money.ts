/**
 * Numéros Mobile Money du Bénin (partagé navigateur / serveur).
 * Format en vigueur depuis le 30/11/2024 : +229 01 + 8 chiffres.
 */
export type MobileNetwork = "mtn_bj" | "moov_bj" | "celtiis_bj";

export const NETWORK_LABEL: Record<MobileNetwork, string> = {
  mtn_bj: "MTN MoMo",
  moov_bj: "Moov Money",
  celtiis_bj: "Celtiis Cash",
};

export const NETWORKS = Object.keys(NETWORK_LABEL) as MobileNetwork[];

export function isMobileNetwork(v: unknown): v is MobileNetwork {
  return typeof v === "string" && (NETWORKS as string[]).includes(v);
}

/**
 * Saisie libre → « +22901XXXXXXXX », ou null si ce n'est pas un numéro béninois valide.
 * Accepte « 01 97 00 00 00 », « 97000000 » (ancien format), « +229 0197000000 », « 00229… ».
 */
export function toBeninMsisdn(raw: string): string | null {
  let v = raw.replace(/[\s.\-()]/g, "");
  if (v.startsWith("00")) v = `+${v.slice(2)}`;
  if (v.startsWith("+229")) v = v.slice(4);
  else if (v.startsWith("229") && v.length > 10) v = v.slice(3);
  if (/^\d{8}$/.test(v)) v = `01${v}`;
  return /^01\d{8}$/.test(v) ? `+229${v}` : null;
}

// Préfixes (2 chiffres après « 01 ») — sources concordantes uniquement ; un préfixe inconnu n'est pas deviné.
const PREFIXES: Record<string, MobileNetwork> = {};
for (const p of ["42", "46", "50", "51", "52", "53", "54", "56", "57", "59", "61", "62", "66", "67", "69", "90", "91", "96", "97"]) PREFIXES[p] = "mtn_bj";
for (const p of ["45", "60", "63", "64", "65", "68", "94", "95", "98", "99"]) PREFIXES[p] = "moov_bj";
for (const p of ["43", "44", "47"]) PREFIXES[p] = "celtiis_bj";

/** Opérateur d'un numéro béninois, ou null s'il ne peut pas être déterminé avec certitude. */
export function detectNetwork(phone: string): MobileNetwork | null {
  const msisdn = toBeninMsisdn(phone);
  const m = msisdn ? /^\+22901(\d{2})/.exec(msisdn) : null;
  return m ? (PREFIXES[m[1]!] ?? null) : null;
}

/** « +2290197000000 » → « 01 97 00 00 00 ». */
export function formatBeninPhone(msisdn: string | null | undefined): string {
  const m = /^\+229(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(msisdn ?? "");
  return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]} ${m[5]}` : (msisdn ?? "");
}
