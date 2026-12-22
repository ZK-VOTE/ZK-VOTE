import * as StellarSdk from "@stellar/stellar-sdk";
import { config } from "../config.js";
import {
  fetchStoredShare,
  getStoredBlob,
  recordSamplingAudit,
} from "./da-storage.js";
import { namespaceForCid } from "./da-erasure.js";
import { DaLightClient, type DaVerificationResult } from "./da-light-client.js";
import { callWithTimeout, relayerKeypair, server } from "./stellar.js";

interface NativeDaCommitment {
  da_root: Buffer | Uint8Array;
  content_hash: Buffer | Uint8Array;
  namespace: Buffer | Uint8Array;
}

interface NativeProposal {
  content_cid: string;
}

function bytesToHex(value: Buffer | Uint8Array): string {
  return Buffer.from(value).toString("hex");
}

/** Read the proposal's DA commitment from Soroban and verify sampled shares. */
export async function verifyProposalDa(
  daoId: number,
  proposalId: number,
): Promise<DaVerificationResult> {
  const rpc = server as StellarSdk.rpc.Server;
  const account = await callWithTimeout(
    () => rpc.getAccount(relayerKeypair.publicKey()),
    "get_proposal_da_account",
  );
  const contract = new StellarSdk.Contract(config.votingContractId!);
  const operation = contract.call(
    "get_proposal_da",
    StellarSdk.nativeToScVal(daoId, { type: "u64" }),
    StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
  );
  const transaction = new StellarSdk.TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(operation)
    .setTimeout(30)
    .build();
  const simulation = await callWithTimeout(
    () => rpc.simulateTransaction(transaction),
    "simulate_proposal_da",
  );
  if (
    !StellarSdk.rpc.Api.isSimulationSuccess(simulation) ||
    !simulation.result?.retval
  ) {
    throw new Error("Unable to read the on-chain proposal DA commitment");
  }
  const commitment = StellarSdk.scValToNative(
    simulation.result.retval,
  ) as NativeDaCommitment | null;
  if (
    !commitment ||
    !commitment.da_root ||
    !commitment.content_hash ||
    !commitment.namespace
  ) {
    throw new Error("Proposal has no on-chain DA commitment");
  }

  const daRoot = bytesToHex(commitment.da_root);
  const contentHash = bytesToHex(commitment.content_hash);
  const namespace = bytesToHex(commitment.namespace);
  const proposalOperation = contract.call(
    "get_proposal",
    StellarSdk.nativeToScVal(daoId, { type: "u64" }),
    StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
  );
  const proposalTransaction = new StellarSdk.TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(proposalOperation)
    .setTimeout(30)
    .build();
  const proposalSimulation = await callWithTimeout(
    () => rpc.simulateTransaction(proposalTransaction),
    "simulate_get_proposal_for_da",
  );
  if (
    !StellarSdk.rpc.Api.isSimulationSuccess(proposalSimulation) ||
    !proposalSimulation.result?.retval
  ) {
    throw new Error("Unable to read proposal content CID for DA verification");
  }
  const proposal = StellarSdk.scValToNative(
    proposalSimulation.result.retval,
  ) as NativeProposal;
  if (typeof proposal.content_cid !== "string") {
    throw new Error("Proposal content CID is invalid");
  }
  const blob = getStoredBlob(daRoot);
  if (
    !blob ||
    blob.cid !== proposal.content_cid ||
    namespace !== namespaceForCid(proposal.content_cid) ||
    blob.contentHash !== contentHash ||
    blob.namespace !== namespace
  ) {
    throw new Error(
      "On-chain DA commitment is not present in the configured DA store",
    );
  }

  const result = await new DaLightClient({
    shareFetcher: fetchStoredShare,
  }).verifyAvailability({
    root: daRoot,
    namespace,
    contentHash,
    size: blob.size,
  });
  recordSamplingAudit(result, blob.cid);
  return result;
}
