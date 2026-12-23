--------------------- MODULE DAAvailability ---------------------
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS Roots, CIDs, MinShares, TotalShares
ASSUME /\ Roots # {} /\ CIDs # {} /\ MinShares = 4 /\ TotalShares = 6

VARIABLES committedRoot, committedCid, pinataAvailable, validShares,
          sampledShares, samplingVerified, voteAccepted

vars == <<committedRoot, committedCid, pinataAvailable, validShares,
          sampledShares, samplingVerified, voteAccepted>>

TypeOK ==
  /\ committedRoot \in Roots \cup {"None"}
  /\ committedCid \in CIDs \cup {"None"}
  /\ pinataAvailable \in BOOLEAN
  /\ validShares \in 0..TotalShares
  /\ sampledShares \in 0..TotalShares
  /\ samplingVerified \in BOOLEAN
  /\ voteAccepted \in BOOLEAN

Init ==
  /\ committedRoot = "None"
  /\ committedCid = "None"
  /\ pinataAvailable = FALSE
  /\ validShares = 0
  /\ sampledShares = 0
  /\ samplingVerified = FALSE
  /\ voteAccepted = FALSE

Commit(root, cid) ==
  /\ committedRoot = "None"
  /\ root \in Roots
  /\ cid \in CIDs
  /\ committedRoot' = root
  /\ committedCid' = cid
  /\ validShares' = TotalShares
  /\ UNCHANGED <<pinataAvailable, sampledShares, samplingVerified, voteAccepted>>

PinataGarbageCollect ==
  /\ pinataAvailable
  /\ pinataAvailable' = FALSE
  /\ UNCHANGED <<committedRoot, committedCid, validShares, sampledShares,
                  samplingVerified, voteAccepted>>

PinataStore ==
  /\ committedCid # "None"
  /\ ~pinataAvailable
  /\ pinataAvailable' = TRUE
  /\ UNCHANGED <<committedRoot, committedCid, validShares, sampledShares,
                  samplingVerified, voteAccepted>>

SampleAvailability(samples) ==
  /\ committedRoot # "None"
  /\ samples \in MinShares..TotalShares
  /\ sampledShares' = samples
  /\ samplingVerified' = (validShares >= MinShares /\ samples >= MinShares)
  /\ UNCHANGED <<committedRoot, committedCid, pinataAvailable, validShares, voteAccepted>>

LoseShares(count) ==
  /\ count \in 0..validShares
  /\ validShares' = validShares - count
  /\ samplingVerified' = FALSE
  /\ UNCHANGED <<committedRoot, committedCid, pinataAvailable, sampledShares, voteAccepted>>

AcceptVote ==
  /\ committedRoot # "None"
  /\ samplingVerified
  /\ voteAccepted' = TRUE
  /\ UNCHANGED <<committedRoot, committedCid, pinataAvailable, validShares,
                  sampledShares, samplingVerified>>

RejectVote ==
  /\ ~samplingVerified
  /\ voteAccepted' = FALSE
  /\ UNCHANGED <<committedRoot, committedCid, pinataAvailable, validShares,
                  sampledShares, samplingVerified>>

Next ==
  \/ \E root \in Roots, cid \in CIDs: Commit(root, cid)
  \/ PinataStore
  \/ PinataGarbageCollect
  \/ \E samples \in MinShares..TotalShares: SampleAvailability(samples)
  \/ \E count \in 0..TotalShares: LoseShares(count)
  \/ AcceptVote
  \/ RejectVote

DACommitmentSoundness == voteAccepted => samplingVerified
PinataIndependence ==
  voteAccepted /\ ~pinataAvailable => samplingVerified

Spec == Init /\ [][Next]_vars

THEOREM Spec => []TypeOK
THEOREM Spec => []DACommitmentSoundness
THEOREM Spec => []PinataIndependence
===============================================================
