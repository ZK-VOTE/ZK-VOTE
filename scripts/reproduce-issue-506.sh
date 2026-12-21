#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

for tool in cargo rustup npm circom docker shasum; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "error: required tool '$tool' is not installed or not on PATH" >&2
    exit 1
  fi
done

if [[ "$(node --version)" != v24.* ]]; then
  echo "error: Node.js 24.x is required by the repository toolchain" >&2
  exit 1
fi

npm ci --prefix backend
npm ci --prefix circuits
rustup target add wasm32v1-none
cargo build --target wasm32v1-none --release --locked
npm run --prefix circuits verify:vote-correspondence
docker run --rm -v "$ROOT:/work" -w /work coqorg/coq:8.20.1 coqc formal-model/vote/VoteRelation.v

shasum -a 256 \
  circuits/build/formal-vote/vote.r1cs \
  circuits/build/formal-vote/vote_js/vote.wasm \
  circuits/build/formal-vote/vote.sym \
  circuits/build/formal-vote/correspondence-manifest.json

echo "Local circuit/contract/Coq artifact build completed."
echo "This script does not execute tests or prove semantic R1CS/Coq equivalence."
echo "A Dockerized backend + Soroban/Horizon concurrency workflow is not yet available; see FIX_REPORT.md."