import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  authGuard,
  ipfsReadLimiter,
  ipfsUploadLimiter,
} from "../middleware/index.js";
import {
  commitContent,
  countStoredBlobs,
  fetchStoredShare,
  getStoredBlob,
  getStoredContent,
  recordSamplingAudit,
} from "../services/da-storage.js";
import { DaLightClient } from "../services/da-light-client.js";
import {
  daSamplingDuration,
  daSamplingTotal,
  daStoredBlobs,
} from "../services/metrics.js";
import type { AsyncHandler } from "../types/index.js";

const router = Router();
const commitSchema = z.object({
  cid: z.string().min(1).max(128),
  contentBase64: z.string().min(4).max(2_000_000),
});

router.post("/da/commit", authGuard, ipfsUploadLimiter, (async (
  req: Request,
  res: Response,
) => {
  const parsed = commitSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: "Invalid DA commit request" });
  let content: Buffer;
  try {
    content = Buffer.from(parsed.data.contentBase64, "base64");
    if (content.toString("base64") !== parsed.data.contentBase64)
      throw new Error("non-canonical base64");
  } catch {
    return res
      .status(400)
      .json({ error: "contentBase64 must be canonical base64" });
  }
  if (content.length > 102_400)
    return res.status(413).json({ error: "DA content exceeds 100 KiB" });
  try {
    const blob = commitContent(parsed.data.cid, content);
    daStoredBlobs.set(countStoredBlobs());
    return res
      .status(201)
      .json({ ...blob, daHeight: blob.daHeight.toString(), verified: true });
  } catch (error) {
    return res.status(500).json({ error: (error as Error).message });
  }
}) as AsyncHandler);

router.get("/da/:root", ipfsReadLimiter, (async (
  req: Request,
  res: Response,
) => {
  const blob = getStoredBlob(req.params.root);
  if (!blob) return res.status(404).json({ error: "DA commitment not found" });
  return res.json({ ...blob, daHeight: blob.daHeight.toString() });
}) as AsyncHandler);

router.get("/da/:root/availability", ipfsReadLimiter, (async (
  req: Request,
  res: Response,
) => {
  const blob = getStoredBlob(req.params.root);
  if (!blob) return res.status(404).json({ error: "DA commitment not found" });
  const started = Date.now();
  const client = new DaLightClient({ shareFetcher: fetchStoredShare });
  const result = await client.verifyAvailability({
    root: blob.daRoot,
    namespace: blob.namespace,
    contentHash: blob.contentHash,
    size: blob.size,
  });
  recordSamplingAudit(result, blob.cid);
  const outcome = result.verified ? "verified" : "unavailable";
  daSamplingTotal.labels(outcome).inc();
  daSamplingDuration.labels(outcome).observe((Date.now() - started) / 1000);
  return res.status(result.verified ? 200 : 503).json(result);
}) as AsyncHandler);

router.get("/da/:root/content", ipfsReadLimiter, (async (
  req: Request,
  res: Response,
) => {
  const blob = getStoredBlob(req.params.root);
  if (!blob) return res.status(404).json({ error: "DA commitment not found" });
  const content = getStoredContent(blob.daRoot);
  if (!content)
    return res.status(503).json({ error: "Verified DA content unavailable" });
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Hash", blob.contentHash);
  return res.status(200).send(content);
}) as AsyncHandler);

router.get("/da/:root/share/:index", ipfsReadLimiter, (async (
  req: Request,
  res: Response,
) => {
  const blob = getStoredBlob(req.params.root);
  const index = Number(req.params.index);
  if (!blob || !Number.isInteger(index) || index < 0 || index >= 6) {
    return res.status(404).json({ error: "DA share not found" });
  }
  const share = await fetchStoredShare(blob.daRoot, index, blob.namespace);
  if (!share) return res.status(404).json({ error: "DA share unavailable" });
  return res.json({
    index: share.index,
    data: share.data.toString("base64"),
    proof: share.proof,
    namespace: share.namespace,
    root: share.root,
  });
}) as AsyncHandler);

export default router;
