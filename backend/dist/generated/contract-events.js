// GENERATED FILE - do not edit.
// Regenerate with: node scripts/generate-event-types.mjs
/**
 * Type guard to check if an event matches a specific type
 */
export function isEventType(event, type) {
    return event.type === type;
}
/**
 * Extract all events of a specific DAO from a list
 */
export function filterEventsByDao(events, daoId) {
    return events.filter((e) => "daoId" in e && e.daoId === daoId);
}
/**
 * Extract vote events for a proposal
 */
export function getProposalVotes(events, daoId, proposalId) {
    return events.filter((e) => e.type === "VoteEvent" &&
        e.daoId === daoId &&
        e.proposalId === proposalId);
}
//# sourceMappingURL=contract-events.js.map