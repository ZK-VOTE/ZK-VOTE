# Contract Entrypoint Security Matrix (ZV-1101 minimal inventory)

Generated/static inventory (manual seed for this slice). CI guard should fail on unclassified new entrypoints.

| Contract | Entrypoint | Auth | Pause/Guard | State transition | Event | Notes |
|---|---|---|---|---|---|---|
| voting | cast_vote | proof+nullifier+root checks | proposal state/tally | records vote/nullifier | VoteCast | anonymous path |
| voting | set_vk_for_depth | admin required | n/a | stores VK | VkSet | security-critical |
| comments | add_anonymous_comment | proof+membership/root checks | n/a | stores comment | CommentCreated | anonymous |
| comments | edit_comment | `author.require_auth()` | n/a | updates content/revision | CommentEdited | public owner |
| comments | delete_comment | `author.require_auth()` | n/a | marks deleted | CommentDeleted | public owner |
| membership-sbt | transfer/transfer_from/approve | n/a | soulbound reject | none | none | must panic/reject |
| membership-tree | register_with_caller | caller auth | cooldown/rate limit | inserts commitment | MemberRegistered | |
| dao-registry | assign_role | admin auth | n/a | sets role | RoleAssigned | |
| dao-registry | init_multisig | admin auth | n/a | sets config | MultisigInit | |
| circuit-registry | propose/approve/execute/cancel_vk_upgrade | admin/multisig | n/a | proposal state/VK active | VK events | |

Exceptions reviewed: read-only getters classified as public/read/no-state/no-event.
