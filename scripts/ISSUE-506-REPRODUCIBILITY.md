# Issue #506 Reproducibility

On a fresh clone, use Node.js 24.x/npm 10.x, the repository-pinned Rust
toolchain and `wasm32v1-none`, Circom 2.1.8 on `PATH`, Docker, and `shasum`.
Run `scripts/reproduce-issue-506.sh` to install backend/circuit dependencies
from lockfiles, build production Rust workspace contracts, compile vote R1CS
and witness WASM, run the source correspondence guard, compile the Coq model
with the pinned `coqorg/coq:8.20.1` image, and print actual artifact hashes.

The script has not been run as part of this change. It does not execute tests,
perform a trusted setup, publish or register a verification key, contact a
network, or establish semantic equivalence between Coq and the compiled R1CS.
The repository's current Docker Compose services do not create an isolated
Soroban/Horizon + backend + database + Litestream topology; full concurrency,
failure-injection, and testnet verification remain separate review gates.