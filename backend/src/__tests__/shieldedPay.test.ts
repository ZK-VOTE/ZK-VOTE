import {
  MAX_SHIELDED_VALUE,
  resetShieldedPoolForTest,
  shieldNote,
  transferShielded,
  unshieldNote,
} from "../services/shieldedTransfer.js";

describe("Shielded transfer pool", () => {
  beforeEach(() => {
    resetShieldedPoolForTest();
  });

  it("rejects double-spend nullifiers and balance conservation violations", () => {
    shieldNote("cm-1", 100n);
    expect(() =>
      transferShielded({
        nullifiers: ["nf-1"],
        inputAmounts: [100n],
        outputAmounts: [120n],
        outputCommitments: ["cm-2"],
      }),
    ).toThrow(/Balance conservation/);

    transferShielded({
      nullifiers: ["nf-1"],
      inputAmounts: [100n],
      outputAmounts: [60n, 40n],
      outputCommitments: ["cm-2", "cm-3"],
    });

    expect(() => unshieldNote("nf-1", 60n)).toThrow(/Double-spend/);
  });

  it("enforces 64-bit value range limits", () => {
    expect(() => shieldNote("cm-overflow", MAX_SHIELDED_VALUE + 1n)).toThrow(
      /64-bit/,
    );
  });
});
