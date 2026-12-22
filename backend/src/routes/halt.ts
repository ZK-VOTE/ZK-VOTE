/**
 * Halt control routes (#1100). Every build and submit, allowed or denied, is
 * audited. Dependencies are injected so the routes are testable without RPC.
 */
import { Router, type Request, type Response, type RequestHandler } from "express";
import { z } from "zod";
import { HaltActionError, type HaltControl } from "../services/haltControl.js";
import { hashClientIp, type RecordAuditLogInput } from "../services/audit.js";
import { log } from "../services/logger.js";

const signer = z.string().regex(/^G[A-Z2-7]{55}$/, "Invalid Stellar address");

export const haltBuildSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("activate"),
    signer,
    // Bitmask of the three contract tiers; 0 and unknown bits are invalid.
    tiers: z.number().int().min(1).max(7),
    reason: z.string().trim().min(1).max(200),
  }),
  z.object({ action: z.literal("ratify"), signer }),
  z.object({ action: z.literal("resume"), signer }),
]);

export const haltSubmitSchema = z.object({ signedXdr: z.string().min(1).max(16_000) });

export interface HaltRouterDeps {
  control: HaltControl;
  waitForTransaction(hash: string): Promise<{ status: string }>;
  audit(entry: RecordAuditLogInput): unknown;
  guards: RequestHandler[];
}

export function createHaltRouter({ control, waitForTransaction, audit, guards }: HaltRouterDeps) {
  const router = Router();

  const record = (req: Request, action: string, statusCode: number, params: Record<string, unknown>) =>
    audit({
      action,
      endpoint: req.path,
      authTokenId: null,
      ipHash: hashClientIp(req.ip),
      requestId: (req.headers["x-request-id"] as string | undefined) ?? null,
      params,
      statusCode,
    });

  const fail = (res: Response, err: unknown): number => {
    const status = err instanceof HaltActionError ? err.status : 502;
    const error = err instanceof HaltActionError ? err.message : "Halt request failed";
    if (!(err instanceof HaltActionError)) {
      log("error", "halt_control_failed", { error: (err as Error).message });
    }
    res.status(status).json({ error });
    return status;
  };

  router.get("/voting/halt/state", ...guards, async (_req, res) => {
    try {
      res.json(await control.readState());
    } catch (err) {
      fail(res, err);
    }
  });

  router.post("/voting/halt/build", ...guards, async (req, res) => {
    const body = haltBuildSchema.safeParse(req.body);
    if (!body.success) {
      record(req, "halt_build_rejected", 400, { body: req.body });
      res.status(400).json({ error: body.error.issues[0].message });
      return;
    }
    const { action } = body.data;
    try {
      const built = await control.build(body.data);
      record(req, `halt_${action}_build`, 200, body.data);
      res.json(built);
    } catch (err) {
      record(req, `halt_${action}_build`, fail(res, err), body.data);
    }
  });

  router.post("/voting/halt/submit", ...guards, async (req, res) => {
    const params: Record<string, unknown> = {};
    let name = "halt_submit";
    try {
      const body = haltSubmitSchema.safeParse(req.body);
      if (!body.success) throw new HaltActionError(400, "signedXdr is required");
      const parsed = control.parseSigned(body.data.signedXdr);
      name = `halt_${parsed.action}_submit`;
      params.signer = parsed.signer;
      params.txHash = await control.send(parsed.tx);

      const result = await waitForTransaction(params.txHash as string);
      if (result.status !== "SUCCESS") {
        throw new HaltActionError(409, "The contract rejected the transaction");
      }
      record(req, name, 200, params);
      res.json({ txHash: params.txHash, state: await control.readState() });
    } catch (err) {
      // Sent but not confirmed: it may still land, so give the guardian the hash.
      const failure =
        params.txHash && !(err instanceof HaltActionError)
          ? new HaltActionError(502, `Submitted but not confirmed: ${params.txHash}`)
          : err;
      record(req, name, fail(res, failure), params);
    }
  });

  return router;
}
