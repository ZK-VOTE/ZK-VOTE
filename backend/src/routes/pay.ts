// @ts-nocheck
import { Router } from "express";
import { sendPayment, sendBatch } from "../services/payments.js";
import { bodyLimit, queryLimiter } from "../middleware/index.js";
import { log } from "../services/logger.js";

console.error("PAY ROUTES LOADED", new Date().toISOString());
log("info", "pay_routes_loaded", {});

const router = Router();

router.post("/pay", bodyLimit("5kb"), async (req, res) => {
  console.error("PAY HANDLER CALLED", JSON.stringify(req.body).slice(0,100));
  log("info", "pay_hit", { body: req.body });
  try {
    const { asset, destination, amount, memo } = req.body;
    if (!asset || !destination || !amount) return res.status(400).json({ error: "asset, destination, amount required" });
    const r = await sendPayment({ asset, destination, amount, memo });
    res.json(r);
  } catch (e: any) {
    console.error("PAY ERR", e.message, e.stack?.slice(0,500));
    res.status(500).json({ error: e.message });
  }
});

import { batch_partial_failure_total } from "../services/metrics.js";
import { shieldNote, transferShielded, unshieldNote } from "../services/shieldedTransfer.js";

router.post("/pay/batch", bodyLimit("256kb"), async (req, res) => {
  try {
    const { ops } = req.body;
    if (!Array.isArray(ops)) return res.status(400).json({ error: "ops array required" });
    const r = await sendBatch(ops);
    res.json(r);
  } catch (e: any) {
    batch_partial_failure_total.inc({ batch_type: "payments", reason: String(e.message || "unknown") });
    res.status(500).json({ error: e.message });
  }
});

router.post("/pay/shield", bodyLimit("5kb"), (req, res) => {
  try {
    const { commitment, amount } = req.body;
    const result = shieldNote(String(commitment), BigInt(amount));
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post("/pay/transfer-shielded", bodyLimit("16kb"), (req, res) => {
  try {
    const { nullifiers, inputAmounts, outputAmounts, outputCommitments } = req.body;
    const result = transferShielded({
      nullifiers: (nullifiers ?? []).map(String),
      inputAmounts: (inputAmounts ?? []).map((v: string | number) => BigInt(v)),
      outputAmounts: (outputAmounts ?? []).map((v: string | number) => BigInt(v)),
      outputCommitments: (outputCommitments ?? []).map(String),
    });
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

router.post("/pay/unshield", bodyLimit("5kb"), (req, res) => {
  try {
    const { nullifier, amount } = req.body;
    const result = unshieldNote(String(nullifier), BigInt(amount));
    res.json(result);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
