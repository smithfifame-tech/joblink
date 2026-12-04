import { describe, expect, it } from "vitest";
import { detectNetwork, formatBeninPhone, toBeninMsisdn } from "@/lib/payments/mobile-money";

describe("numéros Mobile Money Bénin", () => {
  it("normalise les saisies courantes", () => {
    expect(toBeninMsisdn("01 97 00 00 00")).toBe("+2290197000000");
    expect(toBeninMsisdn("97000000")).toBe("+2290197000000");
    expect(toBeninMsisdn("+229 01 65 12 34 56")).toBe("+2290165123456");
    expect(toBeninMsisdn("002290144123456")).toBe("+2290144123456");
    expect(toBeninMsisdn("12345")).toBeNull();
    expect(toBeninMsisdn("+22890123456")).toBeNull();
  });
  it("détecte l'opérateur sans deviner", () => {
    expect(detectNetwork("0197000000")).toBe("mtn_bj");
    expect(detectNetwork("01 65 12 34 56")).toBe("moov_bj");
    expect(detectNetwork("0144123456")).toBe("celtiis_bj");
    expect(detectNetwork("0155123456")).toBeNull();
  });
  it("affiche le numéro par paires", () => {
    expect(formatBeninPhone("+2290197000000")).toBe("01 97 00 00 00");
  });
});
