export const MAX_SHIELDED_VALUE = (1n << 64n) - 1n;

const spentNullifiers = new Set<string>();
const noteCommitments = new Set<string>();

export function assertValidShieldedAmount(amount: bigint): void {
  if (amount <= 0n || amount > MAX_SHIELDED_VALUE) {
    throw new Error("Amount out of 64-bit shielded range");
  }
}

export function shieldNote(commitment: string, amount: bigint): { commitment: string } {
  assertValidShieldedAmount(amount);
  noteCommitments.add(commitment);
  return { commitment };
}

export function transferShielded(params: {
  nullifiers: string[];
  inputAmounts: bigint[];
  outputAmounts: bigint[];
  outputCommitments: string[];
}): { nullifiersSpent: string[]; commitmentsAdded: string[] } {
  const { nullifiers, inputAmounts, outputAmounts, outputCommitments } = params;
  for (const n of nullifiers) {
    if (spentNullifiers.has(n)) {
      throw new Error(`Double-spend detected: nullifier ${n} already spent`);
    }
  }

  let inputSum = 0n;
  for (const amt of inputAmounts) {
    assertValidShieldedAmount(amt);
    inputSum += amt;
  }

  let outputSum = 0n;
  for (const amt of outputAmounts) {
    assertValidShieldedAmount(amt);
    outputSum += amt;
  }

  if (inputSum !== outputSum) {
    throw new Error("Balance conservation violation");
  }

  nullifiers.forEach((n) => spentNullifiers.add(n));
  outputCommitments.forEach((c) => noteCommitments.add(c));
  return { nullifiersSpent: nullifiers, commitmentsAdded: outputCommitments };
}

export function unshieldNote(nullifier: string, amount: bigint): { nullifier: string } {
  assertValidShieldedAmount(amount);
  if (spentNullifiers.has(nullifier)) {
    throw new Error(`Double-spend detected: nullifier ${nullifier} already spent`);
  }
  spentNullifiers.add(nullifier);
  return { nullifier };
}

export function resetShieldedPoolForTest(): void {
  spentNullifiers.clear();
  noteCommitments.clear();
}
