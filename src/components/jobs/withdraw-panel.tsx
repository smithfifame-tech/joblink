"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, Smartphone, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { deletePayoutMethodAction, requestWithdrawalAction } from "@/lib/actions/withdrawals";
import { detectNetwork, formatBeninPhone, NETWORK_LABEL, NETWORKS, toBeninMsisdn, type MobileNetwork } from "@/lib/payments/mobile-money";
import { formatXOF } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import type { PayoutMethod } from "@/types/db";

const NEW = "__new__";

/**
 * Solde disponible + retrait vers un numéro Mobile Money choisi (numéros enregistrés ou nouveau).
 * Le montant affiché est indicatif : le serveur recalcule tout en base au moment du retrait.
 */
export function WithdrawPanel({
  available,
  inProgress,
  methods,
  profilePhone,
  automatic,
}: {
  available: number;
  inProgress: number;
  methods: PayoutMethod[];
  profilePhone: string | null;
  automatic: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const initial = methods.find((m) => m.is_default)?.id ?? methods[0]?.id ?? NEW;
  const [choice, setChoice] = useState<string>(initial);
  const [phone, setPhone] = useState(methods.length === 0 && profilePhone ? formatBeninPhone(profilePhone) : "");
  const [network, setNetwork] = useState<MobileNetwork | "">("");
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = methods.find((m) => m.id === choice);
  const msisdn = choice === NEW ? toBeninMsisdn(phone) : (selected?.phone ?? null);
  const detected = useMemo(() => (choice === NEW && msisdn ? detectNetwork(msisdn) : null), [choice, msisdn]);
  const effectiveNetwork: MobileNetwork | null = choice === NEW ? (network || detected) : (selected?.network ?? null);
  const canSubmit = available > 0 && Boolean(msisdn) && Boolean(effectiveNetwork) && !loading;

  async function submit() {
    if (!msisdn || !effectiveNetwork) return;
    setLoading(true);
    setError(null);
    const res = await requestWithdrawalAction({ phone: msisdn, network: effectiveNetwork, label: choice === NEW ? label : undefined });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setOpen(false);
    toast.success(res.message ?? "Retrait demandé.");
    router.refresh();
  }

  async function remove(id: string) {
    const res = await deletePayoutMethodAction(id);
    if (!res.ok) return toast.error(res.error);
    if (choice === id) setChoice(NEW);
    router.refresh();
  }

  return (
    <Card className="mb-6 overflow-hidden border-primary/20">
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-accent text-primary"><Wallet className="size-6" /></span>
          <div>
            <p className="text-sm text-muted-foreground">Solde disponible</p>
            <p className="text-3xl font-extrabold tracking-tight tabular-nums">{formatXOF(available)}</p>
            {inProgress > 0 && <p className="text-xs text-muted-foreground">{formatXOF(inProgress)} en cours de versement</p>}
          </div>
        </div>
        <Button size="lg" disabled={available <= 0} onClick={() => setOpen(true)}>
          <ArrowUpRight /> Retirer mon argent
        </Button>
      </CardContent>
      {available <= 0 && (
        <p className="border-t bg-muted/40 px-5 py-2.5 text-xs text-muted-foreground">
          Votre argent devient disponible dès que le client a payé une mission que vous avez terminée.
        </p>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Retirer {formatXOF(available)}</DialogTitle>
            <DialogDescription>Choisissez le numéro Mobile Money qui recevra l&apos;argent.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-2" role="radiogroup" aria-label="Numéro de réception">
            {methods.map((m) => (
              <div
                key={m.id}
                className={cn(
                  "flex items-center gap-3 rounded-xl border p-3 transition-colors",
                  choice === m.id ? "border-primary bg-accent/60" : "hover:border-primary/40",
                )}
              >
                <button type="button" role="radio" aria-checked={choice === m.id} onClick={() => setChoice(m.id)} className="flex flex-1 items-center gap-3 text-left">
                  <span className={cn("grid size-5 place-items-center rounded-full border", choice === m.id && "border-primary bg-primary text-white")}>
                    {choice === m.id && <Check className="size-3" />}
                  </span>
                  <span>
                    <span className="block font-semibold tabular-nums">{formatBeninPhone(m.phone)}</span>
                    <span className="block text-xs text-muted-foreground">{NETWORK_LABEL[m.network]}{m.label ? ` · ${m.label}` : ""}</span>
                  </span>
                </button>
                <button type="button" onClick={() => remove(m.id)} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-destructive" aria-label={`Supprimer le numéro ${formatBeninPhone(m.phone)}`}>
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}

            <button
              type="button"
              role="radio"
              aria-checked={choice === NEW}
              onClick={() => setChoice(NEW)}
              className={cn("flex items-center gap-3 rounded-xl border p-3 text-left transition-colors", choice === NEW ? "border-primary bg-accent/60" : "hover:border-primary/40")}
            >
              <span className={cn("grid size-5 place-items-center rounded-full border", choice === NEW && "border-primary bg-primary text-white")}>
                {choice === NEW && <Check className="size-3" />}
              </span>
              <Smartphone className="size-4 text-primary" />
              <span className="font-semibold">{methods.length ? "Utiliser un autre numéro" : "Mon numéro Mobile Money"}</span>
            </button>

            {choice === NEW && (
              <div className="grid gap-3 rounded-xl border border-dashed p-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="wd-phone">Numéro</Label>
                  <Input id="wd-phone" inputMode="tel" autoComplete="tel" placeholder="01 97 00 00 00" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={phone && !msisdn ? true : undefined} />
                  {phone && !msisdn && <p className="text-xs text-destructive">Numéro béninois à 10 chiffres commençant par 01.</p>}
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="wd-network">Opérateur</Label>
                  <NativeSelect id="wd-network" value={network || detected || ""} onChange={(e) => setNetwork(e.target.value as MobileNetwork)}>
                    <option value="" disabled>Choisir l&apos;opérateur</option>
                    {NETWORKS.map((n) => <option key={n} value={n}>{NETWORK_LABEL[n]}</option>)}
                  </NativeSelect>
                  {detected && !network && <p className="text-xs text-muted-foreground">Détecté automatiquement d&apos;après le numéro.</p>}
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="wd-label">Nom du numéro (facultatif)</Label>
                  <Input id="wd-label" maxLength={40} placeholder="Ex. Mon MoMo perso" value={label} onChange={(e) => setLabel(e.target.value)} />
                </div>
                <p className="text-xs text-muted-foreground">Ce numéro est enregistré pour vos prochains retraits.</p>
              </div>
            )}
          </div>

          <p className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
            {automatic
              ? "Le transfert part immédiatement. Vérifiez bien le numéro : un envoi vers un mauvais numéro ne peut pas être annulé."
              : "Votre demande est traitée sous 24 h (jours ouvrés). Vérifiez bien le numéro : un envoi vers un mauvais numéro ne peut pas être annulé."}
          </p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
            <Button onClick={submit} disabled={!canSubmit} loading={loading}>
              Retirer vers {msisdn ? formatBeninPhone(msisdn) : "ce numéro"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
