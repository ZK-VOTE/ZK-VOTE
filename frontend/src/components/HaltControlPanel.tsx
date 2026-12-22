import { useCallback, useEffect, useState } from "react";
import type { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit";
import { relayerFetch } from "../lib/api";
import { Button } from "./ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/Card";
import { ConfirmModal } from "./ui/ConfirmModal";

/** Mirrors HaltState in backend/src/services/haltControl.ts (#1100). */
interface HaltState {
  guardian: string | null;
  signers: string[];
  threshold: number;
  halt: {
    tiers: number;
    reason: string;
    activatedBy: string;
    expiresAt: number;
    ratified: boolean;
    expired: boolean;
  } | null;
  ratifyApprovals: string[];
  resumeApprovals: string[];
}

type Action = "activate" | "ratify" | "resume";

const TIERS = [
  { bit: 1, label: "Vote Submission" },
  { bit: 2, label: "Tally Finalization" },
  { bit: 4, label: "Treasury Execution" },
];

const tierNames = (mask: number) =>
  TIERS.filter((t) => mask & t.bit)
    .map((t) => t.label)
    .join(", ");

async function post(path: string, body: object) {
  const res = await relayerFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error ?? "Halt request failed");
  return data;
}

export default function HaltControlPanel({
  publicKey,
  kit,
}: {
  publicKey: string;
  kit: StellarWalletsKit;
}) {
  const [state, setState] = useState<HaltState | null>(null);
  const [tiers, setTiers] = useState(0);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await (await relayerFetch("/voting/halt/state")).json();
      if (Array.isArray(data?.signers)) setState(data);
    } catch {
      // The status card above already reports relayer failures.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!state) return null;
  const isGuardian = state.guardian === publicKey;
  const isSigner = state.signers.includes(publicKey);
  const { halt } = state;
  if (!isGuardian && !isSigner && halt?.activatedBy !== publicKey) return null;

  const canRatify = isSigner && halt && !halt.ratified && !state.ratifyApprovals.includes(publicKey);
  const canResume =
    halt &&
    (halt.ratified
      ? isSigner && !state.resumeApprovals.includes(publicKey)
      : halt.activatedBy === publicKey);

  const affected = pending === "activate" ? tiers : (halt?.tiers ?? 0);

  const run = async () => {
    const action = pending;
    if (!action) return;
    setPending(null);
    setBusy(true);
    setMessage(null);
    try {
      const { xdr, networkPassphrase } = await post("/voting/halt/build", {
        action,
        signer: publicKey,
        ...(action === "activate" ? { tiers, reason: reason.trim() } : {}),
      });
      const { signedTxXdr } = await kit.signTransaction(xdr, {
        networkPassphrase,
        address: publicKey,
      });
      const result = await post("/voting/halt/submit", { signedXdr: signedTxXdr });
      setState(result.state);
      setMessage(`Confirmed in transaction ${result.txHash}`);
    } catch (err) {
      setMessage((err as Error).message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Halt Controls</CardTitle>
        <CardDescription>
          Each action is signed by your wallet. Halts apply to the whole protocol, not just this DAO.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="text-sm space-y-1">
          <p>
            Quorum: {state.threshold} of {state.signers.length}
          </p>
          {halt ? (
            <>
              <p>
                {halt.ratified ? "Ratified" : halt.expired ? "Expired" : "Fast"} halt on{" "}
                {tierNames(halt.tiers)}: {halt.reason}
              </p>
              {!halt.ratified && (
                <p>Expires {new Date(halt.expiresAt * 1000).toLocaleString()}</p>
              )}
              <p>
                {halt.ratified
                  ? `Resume approvals: ${state.resumeApprovals.length} of ${state.threshold}`
                  : `Ratification approvals: ${state.ratifyApprovals.length} of ${state.threshold}`}
              </p>
            </>
          ) : (
            <p>No halt is active.</p>
          )}
        </div>

        {isGuardian && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Activate a halt</legend>
            {TIERS.map((t) => (
              <label key={t.bit} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={(tiers & t.bit) !== 0}
                  onChange={() => setTiers((mask) => mask ^ t.bit)}
                />
                {t.label}
              </label>
            ))}
            <input
              className="w-full rounded-md border bg-background p-2 text-sm"
              aria-label="Halt reason"
              placeholder="Reason"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              variant="destructive"
              disabled={busy || tiers === 0 || !reason.trim()}
              onClick={() => setPending("activate")}
            >
              Activate halt
            </Button>
          </fieldset>
        )}

        <div className="flex gap-2">
          {canRatify && (
            <Button disabled={busy} onClick={() => setPending("ratify")}>
              Ratify halt
            </Button>
          )}
          {canResume && (
            <Button variant="outline" disabled={busy} onClick={() => setPending("resume")}>
              Resume
            </Button>
          )}
        </div>

        {message && (
          <p role="status" className="text-sm text-muted-foreground break-all">
            {message}
          </p>
        )}
      </CardContent>

      {pending && (
        <ConfirmModal
          isOpen
          onClose={() => setPending(null)}
          onConfirm={run}
          title={`Confirm ${pending}`}
          message={`This affects: ${tierNames(affected)}.`}
          variant={pending === "activate" ? "danger" : "warning"}
        />
      )}
    </Card>
  );
}
