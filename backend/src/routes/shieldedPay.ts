import { Router } from "express";
import { bodyLimit } from "../middleware/index.js";
import { shieldNote, transferShielded, unshieldNote } from "../services/shieldedTransfer.js";

const router = Router();

router.post("/pay/shield", bodyLimit("5kb"), (req, res) => {
  try {
    const { commitment, amount } = req.body;
    res.json(shieldNote(String(commitment), BigInt(amount)));
  } catch (e: unknown) {
    res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

router.post("/pay/transfer-shielded", bodyLimit("16kb"), (req, res) => {
  try {
    const { nullifiers, inputAmounts, outputAmounts, outputCommitments } = req.body;
    res.json(
      transferShielded({
        nullifiers: (nullifiers ?? []).map(String),
        inputAmounts: (inputAmounts ?? []).map((v: string | number) => BigInt(v)),
        outputAmounts: (outputAmounts ?? []).map((v: string | number) => BigInt(v)),
        outputCommitments: (outputCommitments ?? []).map(String),
      }),
    );
  } catch (e: unknown) {
    res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

router.post("/pay/unshield", bodyLimit("5kb"), (req, res) => {
  try {
    const { nullifier, amount } = req.body;
    res.json(unshieldNote(String(nullifier), BigInt(amount)));
  } catch (e: unknown) {
    res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

export default router;
