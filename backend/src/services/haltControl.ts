/**
 * Guardian halt control plane (#1100).
 *
 * The backend never signs. It reads the halt state, returns an unsigned
 * transaction for the guardian's wallet, and relays the signed result. The
 * contract's `require_auth` and signer checks remain the authority; the checks
 * here mirror them so a doomed request is refused (and audited) before signing.
 */
import * as StellarSdk from "@stellar/stellar-sdk";

export const HALT_ACTIONS = {
  activate: "activate_halt",
  ratify: "ratify_halt",
  resume: "resume_halt",
} as const;

export type HaltAction = keyof typeof HALT_ACTIONS;

export interface HaltState {
  guardian: string | null;
  signers: string[];
  threshold: number;
  halt: {
    tiers: number;
    reason: string;
    activatedBy: string;
    activatedAt: number;
    expiresAt: number;
    ratified: boolean;
    /** Unratified and past expiry: no tier is blocked any more. */
    expired: boolean;
  } | null;
  ratifyApprovals: string[];
  resumeApprovals: string[];
}

export class HaltActionError extends Error {
  constructor(
    readonly status: 400 | 403 | 409 | 502 | 503,
    message: string,
  ) {
    super(message);
  }
}

/** Decode the contract's instance storage. O(E) in the number of entries. */
export function decodeHaltState(
  storage: StellarSdk.xdr.ScMapEntry[],
  nowSeconds: number,
): HaltState {
  const values = new Map<string, any>();
  for (const entry of storage) {
    // Unit variants of the contract's DataKey encode as Vec[Symbol(name)].
    const key = StellarSdk.scValToNative(entry.key());
    if (Array.isArray(key) && key.length === 1) {
      values.set(String(key[0]), StellarSdk.scValToNative(entry.val()));
    }
  }

  const info = values.get("HaltState");
  return {
    guardian: values.get("Guardian") ?? null,
    signers: values.get("HaltQuorumSigners") ?? [],
    threshold: Number(values.get("HaltQuorumThreshold") ?? 0),
    halt: info
      ? {
          tiers: Number(info.tiers),
          reason: String(info.reason),
          activatedBy: String(info.activated_by),
          activatedAt: Number(info.activated_at),
          expiresAt: Number(info.expires_at),
          ratified: Boolean(info.ratified),
          expired: !info.ratified && nowSeconds >= Number(info.expires_at),
        }
      : null,
    ratifyApprovals: values.get("HaltRatificationApprovals") ?? [],
    resumeApprovals: values.get("HaltResumeApprovals") ?? [],
  };
}

/** Throws unless the contract would accept `action` from `signer`. O(S) signers. */
export function assertHaltActionAllowed(
  state: HaltState,
  action: HaltAction,
  signer: string,
): void {
  const { halt } = state;

  if (action === "activate") {
    if (signer !== state.guardian) throw new HaltActionError(403, "Signer is not the guardian");
    return;
  }

  if (action === "ratify") {
    if (!state.signers.includes(signer))
      throw new HaltActionError(403, "Signer is not a halt-quorum signer");
    if (!halt) throw new HaltActionError(409, "No halt is active");
    if (halt.ratified) throw new HaltActionError(409, "Halt is already ratified");
    if (state.ratifyApprovals.includes(signer))
      throw new HaltActionError(409, "Signer has already approved ratification");
    return;
  }

  if (!halt) throw new HaltActionError(409, "No halt is active");
  if (!halt.ratified) {
    if (signer !== halt.activatedBy)
      throw new HaltActionError(403, "Only the activating guardian can resume an unratified halt");
    return;
  }
  if (!state.signers.includes(signer))
    throw new HaltActionError(403, "Signer is not a halt-quorum signer");
  if (state.resumeApprovals.includes(signer))
    throw new HaltActionError(409, "Signer has already approved resuming");
}

export interface HaltControlDeps {
  server: unknown;
  votingContractId: string | undefined;
  networkPassphrase: string;
  callWithTimeout<T>(fn: () => Promise<T>, label: string): Promise<T>;
}

export interface BuildHaltRequest {
  action: HaltAction;
  signer: string;
  tiers?: number;
  reason?: string;
}

export function createHaltControl(deps: HaltControlDeps) {
  const rpc = () => deps.server as StellarSdk.rpc.Server;
  const contractId = () => {
    if (!deps.votingContractId) throw new HaltActionError(503, "Voting contract is not configured");
    return deps.votingContractId;
  };

  async function readState(): Promise<HaltState> {
    const id = contractId();
    const entry = await deps.callWithTimeout(
      () => rpc().getContractData(id, StellarSdk.xdr.ScVal.scvLedgerKeyContractInstance()),
      "halt_state_read",
    );
    const storage = entry.val.contractData().val().instance().storage() ?? [];
    return decodeHaltState(storage, Math.floor(Date.now() / 1000));
  }

  async function build(req: BuildHaltRequest) {
    const state = await readState();
    assertHaltActionAllowed(state, req.action, req.signer);

    const signer = StellarSdk.Address.fromString(req.signer).toScVal();
    const args =
      req.action === "activate"
        ? [
            StellarSdk.nativeToScVal(req.tiers, { type: "u32" }),
            StellarSdk.nativeToScVal(req.reason ?? "", { type: "string" }),
            signer,
          ]
        : [signer];

    const account = await deps.callWithTimeout(
      () => rpc().getAccount(req.signer),
      "halt_signer_account",
    );
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: deps.networkPassphrase,
    })
      .addOperation(new StellarSdk.Contract(contractId()).call(HALT_ACTIONS[req.action], ...args))
      .setTimeout(300)
      .build();

    // Simulates, then attaches footprint, auth and resource fee. The signer is
    // the source account, so the envelope signature also satisfies require_auth.
    const prepared = await deps.callWithTimeout(
      () => rpc().prepareTransaction(tx),
      "halt_prepare",
    );
    return { xdr: prepared.toXDR(), networkPassphrase: deps.networkPassphrase };
  }

  /** Accept only a single halt invocation of our voting contract, then send it. */
  function parseSigned(signedXdr: string) {
    let tx: StellarSdk.Transaction | StellarSdk.FeeBumpTransaction;
    try {
      tx = StellarSdk.TransactionBuilder.fromXDR(signedXdr, deps.networkPassphrase);
    } catch {
      throw new HaltActionError(400, "Invalid transaction XDR");
    }
    const reject = () =>
      new HaltActionError(400, "Transaction must be a single halt call on the voting contract");
    if (!(tx instanceof StellarSdk.Transaction) || tx.operations.length !== 1) throw reject();
    const op = tx.operations[0];
    if (op.type !== "invokeHostFunction") throw reject();
    if (op.func.switch().name !== "hostFunctionTypeInvokeContract") throw reject();
    const call = op.func.invokeContract();
    if (StellarSdk.Address.fromScAddress(call.contractAddress()).toString() !== contractId())
      throw reject();

    const fn = call.functionName().toString();
    const action = (Object.keys(HALT_ACTIONS) as HaltAction[]).find(
      (a) => HALT_ACTIONS[a] === fn,
    );
    const signerArg = call.args().at(-1);
    if (!action || !signerArg) throw reject();
    return { tx, action, signer: String(StellarSdk.scValToNative(signerArg)) };
  }

  async function send(tx: StellarSdk.Transaction): Promise<string> {
    const sent = await deps.callWithTimeout(() => rpc().sendTransaction(tx), "halt_submit");
    if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
      throw new HaltActionError(502, `Network did not accept the transaction (${sent.status})`);
    }
    return sent.hash;
  }

  return { readState, build, parseSigned, send };
}

export type HaltControl = ReturnType<typeof createHaltControl>;
