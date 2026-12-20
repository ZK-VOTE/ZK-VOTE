# Shielded Transfers Threat Model

- **Value Range**: `RangeProof64` restricts shielded note values to unsigned 64-bit integers (`1 <= amount <= 2^64 - 1`). Values outside this range are rejected both by the circuit and relayer API.
- **Unlinkability & Double-Spend Prevention**: Shielded transfers consume nullifiers once and enforce exact input/output balance conservation without revealing sender or recipient note linkages to the relayer.
