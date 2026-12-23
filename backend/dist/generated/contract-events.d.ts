export interface ContractEvent {
    topic: string[];
    data: unknown;
    contractId: string;
    ledger: number;
    txHash: string;
}
/** bridge, schema version 1 */
export interface VoteRelayedEvent {
    type: "VoteRelayedEvent";
    daoId: number;
    proposalId: number;
    nullifier: string;
    voteChoice: boolean;
    voteRoot: string;
    relayedBy: string;
}
/** bridge, schema version 1 */
export interface BridgeContractUpgraded {
    type: "ContractUpgraded";
    from: number;
    to: number;
}
/** bridge, schema version 1 */
export interface RelayerUpdatedEvent {
    type: "RelayerUpdatedEvent";
    relayer: string;
    authorized: boolean;
}
/** circuit-registry, schema version 1 */
export interface CircuitRegisteredEvent {
    type: "CircuitRegisteredEvent";
    circuitId: string;
    circuitType: unknown;
    registeredAt: string;
}
/** circuit-registry, schema version 1 */
export interface CeremonyHashUpdatedEvent {
    type: "CeremonyHashUpdatedEvent";
    circuitId: string;
    circuitType: unknown;
    ceremonyTranscriptHash: string;
}
/** circuit-registry, schema version 1 */
export interface DaoMigrationEvent {
    type: "DaoMigrationEvent";
    daoId: number;
    fromCircuitId: string;
    toCircuitId: string;
    deadline: string;
}
/** circuit-registry, schema version 1 */
export interface CircuitUpgradedEvent {
    type: "CircuitUpgradedEvent";
    daoId: number;
    circuitType: unknown;
    toCircuitId: string;
}
/** circuit-registry, schema version 1 */
export interface VkProposalCreatedEvent {
    type: "VkProposalCreatedEvent";
    proposalId: number;
    circuitId: string;
    circuitType: unknown;
    proposedBy: string;
    executeAfter: string;
    requiredApprovals: number;
}
/** circuit-registry, schema version 1 */
export interface VkProposalApprovedEvent {
    type: "VkProposalApprovedEvent";
    proposalId: number;
    approver: string;
    currentApprovals: number;
    requiredApprovals: number;
}
/** circuit-registry, schema version 1 */
export interface VkProposalExecutedEvent {
    type: "VkProposalExecutedEvent";
    proposalId: number;
    circuitId: string;
    circuitType: unknown;
}
/** circuit-registry, schema version 1 */
export interface VkProposalCancelledEvent {
    type: "VkProposalCancelledEvent";
    proposalId: number;
    cancelledBy: string;
}
/** comments, schema version 1 */
export interface CommentCreatedEvent {
    type: "CommentCreatedEvent";
    daoId: number;
    proposalId: number;
    commentId: string;
    isAnonymous: boolean;
}
/** comments, schema version 1 */
export interface CommentEditedEvent {
    type: "CommentEditedEvent";
    daoId: number;
    proposalId: number;
    commentId: string;
}
/** comments, schema version 1 */
export interface CommentDeletedEvent {
    type: "CommentDeletedEvent";
    daoId: number;
    proposalId: number;
    commentId: string;
    deletedBy: number;
    reasonHash: string;
}
/** comments, schema version 1 */
export interface CommentsContractUpgraded {
    type: "ContractUpgraded";
    from: number;
    to: number;
}
/** dao-registry, schema version 1 */
export interface RoleAssignedEvent {
    type: "RoleAssignedEvent";
    daoId: number;
    member: string;
    role: number;
}
/** dao-registry, schema version 1 */
export interface RoleRevokedEvent {
    type: "RoleRevokedEvent";
    daoId: number;
    member: string;
}
/** dao-registry, schema version 1 */
export interface MultisigConfiguredEvent {
    type: "MultisigConfiguredEvent";
    daoId: number;
    signerCount: number;
    threshold: number;
}
/** dao-registry, schema version 1 */
export interface MultisigProposalCreatedEvent {
    type: "MultisigProposalCreatedEvent";
    daoId: number;
    proposalId: number;
    proposer: string;
    actionType: string;
    expiresAt: string;
}
/** dao-registry, schema version 1 */
export interface MultisigProposalSignedEvent {
    type: "MultisigProposalSignedEvent";
    daoId: number;
    proposalId: number;
    signer: string;
    signatureCount: number;
}
/** dao-registry, schema version 1 */
export interface MultisigProposalExecutedEvent {
    type: "MultisigProposalExecutedEvent";
    daoId: number;
    proposalId: number;
    actionType: string;
}
/** dao-registry, schema version 1 */
export interface DaoCreateEvent {
    type: "DaoCreateEvent";
    daoId: number;
    admin: string;
    name: string;
}
/** dao-registry, schema version 1 */
export interface DaoCreatedIdempotentEvent {
    type: "DaoCreatedIdempotentEvent";
    idempotencyKey: string;
    daoId: number;
    created: boolean;
}
/** dao-registry, schema version 1 */
export interface CircuitUpgradeProposedEvent {
    type: "CircuitUpgradeProposedEvent";
    daoId: number;
    fromCircuitId: string;
    toCircuitId: string;
    deadline: string;
}
/** dao-registry, schema version 1 */
export interface CircuitUpgradeApprovedEvent {
    type: "CircuitUpgradeApprovedEvent";
    daoId: number;
    proposalId: number;
}
/** dao-registry, schema version 1 */
export interface ContractUpgradeProposedEvent {
    type: "ContractUpgradeProposedEvent";
    daoId: number;
    proposalId: number;
    targetContract: string;
    fromVersion: number;
    toVersion: number;
    eta: string;
    expiresAt: string;
}
/** dao-registry, schema version 1 */
export interface ContractUpgradeExecutedEvent {
    type: "ContractUpgradeExecutedEvent";
    daoId: number;
    proposalId: number;
    targetContract: string;
    toVersion: number;
}
/** dao-registry, schema version 1 */
export interface DaoRegistryContractRollbackEvent {
    type: "ContractRollbackEvent";
    daoId: number;
    proposalId: number;
    targetContract: string;
    toVersion: number;
}
/** dao-registry, schema version 1 */
export interface AdminXferEvent {
    type: "AdminXferEvent";
    daoId: number;
    oldAdmin: string;
    newAdmin: string;
}
/** dao-registry, schema version 1 */
export interface DaoRegistryContractUpgraded {
    type: "ContractUpgraded";
    from: number;
    to: number;
}
/** dao-registry, schema version 1 */
export interface StorageFootprintUpdatedEvent {
    type: "StorageFootprintUpdatedEvent";
    daoId: number;
    category: number;
    totalEntries: number;
    totalBytes: string;
}
/** dao-registry, schema version 1 */
export interface DaoQuotaUpdatedEvent {
    type: "DaoQuotaUpdatedEvent";
    daoId: number;
    maxEntries: number;
    maxBytes: string;
}
/** membership-sbt, schema version 1 */
export interface SbtMintEvent {
    type: "SbtMintEvent";
    daoId: number;
    to: string;
}
/** membership-sbt, schema version 1 */
export interface SbtRevokeEvent {
    type: "SbtRevokeEvent";
    daoId: number;
    member: string;
}
/** membership-sbt, schema version 1 */
export interface SbtLeaveEvent {
    type: "SbtLeaveEvent";
    daoId: number;
    member: string;
}
/** membership-sbt, schema version 1 */
export interface ReputationChangedEvent {
    type: "ReputationChangedEvent";
    daoId: number;
    member: string;
    oldScore: number;
    newScore: number;
    reason: string;
}
/** membership-sbt, schema version 1 */
export interface MembershipSbtContractUpgraded {
    type: "ContractUpgraded";
    from: number;
    to: number;
}
/** membership-tree, schema version 1 */
export interface TreeInitEvent {
    type: "TreeInitEvent";
    daoId: number;
    depth: number;
    emptyRoot: string;
    rootIndex: number;
}
/** membership-tree, schema version 1 */
export interface CommitEvent {
    type: "CommitEvent";
    daoId: number;
    commitment: string;
    index: number;
    newRoot: string;
    rootIndex: number;
}
/** membership-tree, schema version 1 */
export interface RemovalEvent {
    type: "RemovalEvent";
    daoId: number;
    member: string;
    index: number;
    newRoot: string;
    rootIndex: number;
}
/** membership-tree, schema version 1 */
export interface ReinstatementEvent {
    type: "ReinstatementEvent";
    daoId: number;
    member: string;
    reinstatedAt: string;
}
/** membership-tree, schema version 1 */
export interface ExclusionProofVerified {
    type: "ExclusionProofVerified";
    daoId: number;
    commitment: string;
    isRevoked: boolean;
}
/** membership-tree, schema version 1 */
export interface MembershipTreeContractUpgraded {
    type: "ContractUpgraded";
    from: number;
    to: number;
}
/** membership-tree, schema version 1 */
export interface PqCommitmentStored {
    type: "PqCommitmentStored";
    daoId: number;
    proposalId: number;
    member: string;
    pqCommitment: string;
    classicalRoot: string;
    pqRoot: string;
}
/** membership-tree, schema version 1 */
export interface RootEvictedEvent {
    type: "RootEvictedEvent";
    daoId: number;
    evictedRoot: string;
    rootsLenAfter: number;
}
/** membership-tree, schema version 1 */
export interface CommitmentCommittedEvent {
    type: "CommitmentCommittedEvent";
    daoId: number;
    member: string;
    commitmentHash: string;
    committedAtLedger: number;
}
/** membership-tree, schema version 1 */
export interface CommitmentRevealedEvent {
    type: "CommitmentRevealedEvent";
    daoId: number;
    member: string;
    commitment: string;
    index: number;
}
/** membership-tree, schema version 1 */
export interface EpochAdvancedEvent {
    type: "EpochAdvancedEvent";
    daoId: number;
    epoch: number;
    root: string;
    advancedAt: string;
}
/** rewards, schema version 1 */
export interface RewardsVKSetEvent {
    type: "VKSetEvent";
    daoId: number;
}
/** rewards, schema version 1 */
export interface TreasuryFunded {
    type: "TreasuryFunded";
    daoId: number;
    amount: string;
    newBalance: string;
}
/** rewards, schema version 1 */
export interface RewardSet {
    type: "RewardSet";
    daoId: number;
    amount: string;
}
/** rewards, schema version 1 */
export interface ClaimEvent {
    type: "ClaimEvent";
    daoId: number;
    proposalId: number;
    claimNullifier: string;
    voteNullifier: string;
}
/** rewards, schema version 1 */
export interface RewardsContractUpgraded {
    type: "ContractUpgraded";
    from: number;
    to: number;
}
/** threshold-crypto, schema version 1 */
export interface TreasuryProposedEvent {
    type: "TreasuryProposedEvent";
    id: string;
    proposer: string;
    digest: string;
    expiresAt: string;
}
/** threshold-crypto, schema version 1 */
export interface TreasuryApprovedEvent {
    type: "TreasuryApprovedEvent";
    id: string;
    signer: string;
    approvals: number;
}
/** threshold-crypto, schema version 1 */
export interface TreasurySpendExecutedEvent {
    type: "TreasurySpendExecutedEvent";
    id: string;
    token: string;
    to: string;
    amount: string;
    approvals: number;
}
/** threshold-crypto, schema version 1 */
export interface SignerSetRotatedEvent {
    type: "SignerSetRotatedEvent";
    id: string;
    oldVersion: number;
    newVersion: number;
    signers: string[];
    threshold: number;
    largeThreshold: number;
    approvals: number;
}
/** token, schema version 2 */
export interface ShieldEvent {
    type: "ShieldEvent";
    from: string;
    amount: string;
    commitment: string;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface ShieldedTransferEvent {
    type: "ShieldedTransferEvent";
    commitmentCount: number;
    publicFee: string;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface UnshieldEvent {
    type: "UnshieldEvent";
    to: string;
    amount: string;
    nullifier: string;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface ApproveEvent {
    type: "ApproveEvent";
    from: string;
    spender: string;
    amount: string;
    expirationLedger: number;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface TransferEvent {
    type: "TransferEvent";
    from: string;
    to: string;
    amount: string;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface MintEvent {
    type: "MintEvent";
    admin: string;
    to: string;
    amount: string;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface DelegateChanged {
    type: "DelegateChanged";
    delegator: string;
    fromDelegatee: unknown;
    toDelegatee: unknown;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface BurnEvent {
    type: "BurnEvent";
    from: string;
    amount: string;
    newSupply: string;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface TokenContractUpgraded {
    type: "ContractUpgraded";
    from: number;
    to: number;
    schemaVersion?: number;
}
/** token, schema version 2 */
export interface ClawbackExecuted {
    type: "ClawbackExecuted";
    target: string;
    amount: string;
    reason: string;
    executor: string;
    newSupply: string;
    schemaVersion?: number;
}
/** transcript-registry, schema version 1 */
export interface TranscriptRegisteredEvent {
    type: "TranscriptRegisteredEvent";
    transcriptHash: string;
    vkHash: string;
    circuitId: string;
    contributorsCount: number;
}
/** transcript-registry, schema version 1 */
export interface ContributionRecordedEvent {
    type: "ContributionRecordedEvent";
    newHash: string;
    step: number;
    contributorTag: string;
}
/** voting, schema version 2 */
export interface EncryptedVoteEvent {
    type: "EncryptedVoteEvent";
    daoId: number;
    proposalId: number;
    nullifier: string;
    c1: string;
    cYes: string;
    cNo: string;
    epoch: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface EncryptedTallyFinalizedEvent {
    type: "EncryptedTallyFinalizedEvent";
    daoId: number;
    proposalId: number;
    yesVotes: string;
    noVotes: string;
    ballotCount: string;
    epoch: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface EncryptedVKSetEvent {
    type: "EncryptedVKSetEvent";
    daoId: number;
    version: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VotingVKSetEvent {
    type: "VKSetEvent";
    daoId: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface ProposalEvent {
    type: "ProposalEvent";
    daoId: number;
    proposalId: number;
    title: string;
    contentCid: string;
    creator: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface ProposalClosedEvent {
    type: "ProposalClosedEvent";
    daoId: number;
    proposalId: number;
    closedBy: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface ProposalArchivedEvent {
    type: "ProposalArchivedEvent";
    daoId: number;
    proposalId: number;
    archivedBy: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VoteEvent {
    type: "VoteEvent";
    daoId: number;
    proposalId: number;
    choice: boolean;
    nullifier: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VoteBatchEvent {
    type: "VoteBatchEvent";
    daoId: number;
    proposalId: number;
    votes: number;
    yesVotes: number;
    noVotes: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface RelayerAttributionEvent {
    type: "RelayerAttributionEvent";
    daoId: number;
    proposalId: number;
    nullifier: string;
    relayer: string;
    path: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface RelayerRotationEvent {
    type: "RelayerRotationEvent";
    relayer: string;
    action: string;
    previous: unknown;
    guardian: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface RelayerPolicyEvent {
    type: "RelayerPolicyEvent";
    action: string;
    required: boolean;
    guardian: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface AtRiskVoterAlert {
    type: "AtRiskVoterAlert";
    daoId: number;
    atRiskRoot: string;
    proposalId: number;
    deadline: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VotingContractUpgraded {
    type: "ContractUpgraded";
    from: number;
    to: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface StorageMigratedEvent {
    type: "StorageMigratedEvent";
    fromVersion: number;
    toVersion: number;
    storageVersion: number;
    payloadHash: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VotingContractRollbackEvent {
    type: "ContractRollbackEvent";
    from: number;
    to: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface UpgradePreparedEvent {
    type: "UpgradePreparedEvent";
    fromVersion: number;
    toVersion: number;
    manifestHash: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface UpgradeVerifiedEvent {
    type: "UpgradeVerifiedEvent";
    fromVersion: number;
    toVersion: number;
    storageVersion: number;
    manifestHash: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface MigrationWindowEvent {
    type: "MigrationWindowEvent";
    open: boolean;
    fromVersion: number;
    toVersion: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface ContractPausedEvent {
    type: "ContractPausedEvent";
    guardian: string;
    pausedAt: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface RandomnessCommittedEvent {
    type: "RandomnessCommittedEvent";
    daoId: number;
    proposalId: number;
    participant: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface ContractUnpausedEvent {
    type: "ContractUnpausedEvent";
    guardian: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface HaltActivatedEvent {
    type: "HaltActivatedEvent";
    tiers: number;
    activatedBy: string;
    expiresAt: string;
    reason: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface HaltRatifiedEvent {
    type: "HaltRatifiedEvent";
    tiers: number;
    approvals: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface HaltResumedEvent {
    type: "HaltResumedEvent";
    tiers: number;
    resumedBy: string;
    viaQuorum: boolean;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface RandomnessRevealedEvent {
    type: "RandomnessRevealedEvent";
    daoId: number;
    proposalId: number;
    participant: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface CandidateSeedFinalizedEvent {
    type: "CandidateSeedFinalizedEvent";
    daoId: number;
    proposalId: number;
    seed: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface QvVoteEvent {
    type: "QvVoteEvent";
    daoId: number;
    proposalId: number;
    nullifier: string;
    totalCreditsSpent: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface WeightedVoteEvent {
    type: "WeightedVoteEvent";
    daoId: number;
    proposalId: number;
    choice: boolean;
    weight: number;
    nullifier: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface SybilWeightCapSetEvent {
    type: "SybilWeightCapSetEvent";
    daoId: number;
    proposalId: number;
    cap: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VoteCommittedEvent {
    type: "VoteCommittedEvent";
    daoId: number;
    proposalId: number;
    nullifier: string;
    commitIndex: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VoteRevealedEvent {
    type: "VoteRevealedEvent";
    daoId: number;
    proposalId: number;
    nullifier: string;
    choice: boolean;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface CommitRevealConfiguredEvent {
    type: "CommitRevealConfiguredEvent";
    daoId: number;
    proposalId: number;
    commitDeadline: string;
    revealOpensAt: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface DelegationRegisteredEvent {
    type: "DelegationRegisteredEvent";
    daoId: number;
    proposalId: number;
    delegationCommitment: string;
    delegateTag: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface DelegatedVoteEvent {
    type: "DelegatedVoteEvent";
    daoId: number;
    proposalId: number;
    choice: boolean;
    delegationNullifier: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface DelegationRevokedEvent {
    type: "DelegationRevokedEvent";
    daoId: number;
    proposalId: number;
    delegationCommitment: string;
    reclaimNullifier: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VdfSubmittedEvent {
    type: "VdfSubmittedEvent";
    daoId: number;
    proposalId: number;
    output: string;
    delay: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface RecursiveTallySubmittedEvent {
    type: "RecursiveTallySubmittedEvent";
    daoId: number;
    proposalId: number;
    numVotes: string;
    yesVotes: string;
    noVotes: string;
    finalNullifierAcc: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface QvTallyEvent {
    type: "QvTallyEvent";
    daoId: number;
    roundId: string;
    ballots: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface VdfVerifiedEvent {
    type: "VdfVerifiedEvent";
    daoId: number;
    proposalId: number;
    verified: boolean;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface ElectionStatusChangedEvent {
    type: "ElectionStatusChangedEvent";
    daoId: number;
    proposalId: number;
    oldState: string;
    newState: string;
    oldRoot: string;
    newRoot: string;
    updatedAt: string;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface TtlExtensionRejectedEvent {
    type: "TtlExtensionRejectedEvent";
    daoId: number;
    priority: number;
    requestedCost: number;
    consumedBudget: number;
    maxBudget: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface TtlExtensionAppliedEvent {
    type: "TtlExtensionAppliedEvent";
    daoId: number;
    priority: number;
    cost: number;
    consumedBudget: number;
    remainingBudget: number;
    schemaVersion?: number;
}
/** voting, schema version 2 */
export interface TtlBudgetConfiguredEvent {
    type: "TtlBudgetConfiguredEvent";
    daoId: number;
    maxBudget: number;
    periodLengthLedgers: number;
    schemaVersion?: number;
}
export type SmartContractEvent = VoteRelayedEvent | BridgeContractUpgraded | RelayerUpdatedEvent | CircuitRegisteredEvent | CeremonyHashUpdatedEvent | DaoMigrationEvent | CircuitUpgradedEvent | VkProposalCreatedEvent | VkProposalApprovedEvent | VkProposalExecutedEvent | VkProposalCancelledEvent | CommentCreatedEvent | CommentEditedEvent | CommentDeletedEvent | CommentsContractUpgraded | RoleAssignedEvent | RoleRevokedEvent | MultisigConfiguredEvent | MultisigProposalCreatedEvent | MultisigProposalSignedEvent | MultisigProposalExecutedEvent | DaoCreateEvent | DaoCreatedIdempotentEvent | CircuitUpgradeProposedEvent | CircuitUpgradeApprovedEvent | ContractUpgradeProposedEvent | ContractUpgradeExecutedEvent | DaoRegistryContractRollbackEvent | AdminXferEvent | DaoRegistryContractUpgraded | StorageFootprintUpdatedEvent | DaoQuotaUpdatedEvent | SbtMintEvent | SbtRevokeEvent | SbtLeaveEvent | ReputationChangedEvent | MembershipSbtContractUpgraded | TreeInitEvent | CommitEvent | RemovalEvent | ReinstatementEvent | ExclusionProofVerified | MembershipTreeContractUpgraded | PqCommitmentStored | RootEvictedEvent | CommitmentCommittedEvent | CommitmentRevealedEvent | EpochAdvancedEvent | RewardsVKSetEvent | TreasuryFunded | RewardSet | ClaimEvent | RewardsContractUpgraded | TreasuryProposedEvent | TreasuryApprovedEvent | TreasurySpendExecutedEvent | SignerSetRotatedEvent | ShieldEvent | ShieldedTransferEvent | UnshieldEvent | ApproveEvent | TransferEvent | MintEvent | DelegateChanged | BurnEvent | TokenContractUpgraded | ClawbackExecuted | TranscriptRegisteredEvent | ContributionRecordedEvent | EncryptedVoteEvent | EncryptedTallyFinalizedEvent | EncryptedVKSetEvent | VotingVKSetEvent | ProposalEvent | ProposalClosedEvent | ProposalArchivedEvent | VoteEvent | VoteBatchEvent | RelayerAttributionEvent | RelayerRotationEvent | RelayerPolicyEvent | AtRiskVoterAlert | VotingContractUpgraded | StorageMigratedEvent | VotingContractRollbackEvent | UpgradePreparedEvent | UpgradeVerifiedEvent | MigrationWindowEvent | ContractPausedEvent | RandomnessCommittedEvent | ContractUnpausedEvent | HaltActivatedEvent | HaltRatifiedEvent | HaltResumedEvent | RandomnessRevealedEvent | CandidateSeedFinalizedEvent | QvVoteEvent | WeightedVoteEvent | SybilWeightCapSetEvent | VoteCommittedEvent | VoteRevealedEvent | CommitRevealConfiguredEvent | DelegationRegisteredEvent | DelegatedVoteEvent | DelegationRevokedEvent | VdfSubmittedEvent | RecursiveTallySubmittedEvent | QvTallyEvent | VdfVerifiedEvent | ElectionStatusChangedEvent | TtlExtensionRejectedEvent | TtlExtensionAppliedEvent | TtlBudgetConfiguredEvent;
/**
 * Type guard to check if an event matches a specific type
 */
export declare function isEventType<T extends SmartContractEvent>(event: SmartContractEvent, type: T["type"]): event is Extract<SmartContractEvent, {
    type: T["type"];
}>;
/**
 * Extract all events of a specific DAO from a list
 */
export declare function filterEventsByDao(events: SmartContractEvent[], daoId: number): SmartContractEvent[];
/**
 * Extract vote events for a proposal
 */
export declare function getProposalVotes(events: SmartContractEvent[], daoId: number, proposalId: number): VoteEvent[];
//# sourceMappingURL=contract-events.d.ts.map