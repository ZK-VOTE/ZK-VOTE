import assert from 'node:assert/strict';

export function loadStressConfig(env = process.env) {
  const rpcUrl = env.STELLAR_RPC_URL || 'http://127.0.0.1:8000/soroban/rpc';
  const registryId = env.ZKVOTE_REGISTRY_CONTRACT_ID;
  const relayerToken = env.ZKVOTE_RELAYER_TOKEN;

  assert.ok(registryId, 'ZKVOTE_REGISTRY_CONTRACT_ID must be set');
  assert.ok(relayerToken, 'ZKVOTE_RELAYER_TOKEN must be set');

  return {
    rpcUrl,
    registryId,
    relayerToken,
    targetVotesPerSec: Number(env.STRESS_VOTES_PER_SEC || 25),
    daoCount: Number(env.STRESS_DAO_COUNT || 5),
    merkleTreeDepth: Number(env.STRESS_TREE_DEPTH || 20),
    proofConcurrency: Number(env.STRESS_PROOF_CONCURRENCY || 8),
  };
}
