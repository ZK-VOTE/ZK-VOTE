import * as StellarSdk from "@stellar/stellar-sdk";
import { config } from "../config.js";
import { fetchStoredShare, getStoredBlob, recordSamplingAudit } from "./da-storage.js";
import { DaLightClient } from "./da-light-client.js";
import { relayerKeypair, server } from "./stellar.js";
function bytesToHex(value) {
    return Buffer.from(value).toString("hex");
}
/** Read the proposal's DA commitment from Soroban and verify sampled shares. */
export async function verifyProposalDa(daoId, proposalId) {
    const rpc = server;
    const account = await rpc.getAccount(relayerKeypair.publicKey());
    const contract = new StellarSdk.Contract(config.votingContractId);
    const operation = contract.call("get_proposal_da", StellarSdk.nativeToScVal(daoId, { type: "u64" }), StellarSdk.nativeToScVal(proposalId, { type: "u64" }));
    const transaction = new StellarSdk.TransactionBuilder(account, {
        fee: "100",
        networkPassphrase: config.networkPassphrase,
    })
        .addOperation(operation)
        .setTimeout(30)
        .build();
    const simulation = await rpc.simulateTransaction(transaction);
    if (!StellarSdk.rpc.Api.isSimulationSuccess(simulation) || !simulation.result?.retval) {
        throw new Error("Unable to read the on-chain proposal DA commitment");
    }
    const commitment = StellarSdk.scValToNative(simulation.result.retval);
    if (!commitment || !commitment.da_root || !commitment.content_hash || !commitment.namespace) {
        throw new Error("Proposal has no on-chain DA commitment");
    }
    const daRoot = bytesToHex(commitment.da_root);
    const contentHash = bytesToHex(commitment.content_hash);
    const namespace = bytesToHex(commitment.namespace);
    const blob = getStoredBlob(daRoot);
    if (!blob || blob.contentHash !== contentHash || blob.namespace !== namespace) {
        throw new Error("On-chain DA commitment is not present in the configured DA store");
    }
    const result = await new DaLightClient({ shareFetcher: fetchStoredShare }).verifyAvailability({
        root: daRoot,
        namespace,
        contentHash,
        size: blob.size,
    });
    recordSamplingAudit(result, blob.cid);
    return result;
}
//# sourceMappingURL=proposal-da.js.map