/**
 * In-process fault adapter for the dependency drills (#1093). Faults are raised
 * in the same shapes the real RPC/Horizon clients throw, so the relayer's own
 * retry and fail-closed code is what gets exercised. No network, no credentials.
 */
import { HttpStatusError } from "../../src/services/endpoint-pool.js";

export type Fault =
  | { status: number; retryAfterMs?: number }
  /** The request never answers; the caller's timeout must fire. */
  | "hang"
  /** The dependency applies the request, then the reply is lost (504). */
  | "lost_reply";

/**
 * A fake ledger-backed dependency. Each call consumes the next scripted fault;
 * once the script is empty the dependency is healthy again. `applied` holds
 * every distinct effect, so a double spend shows up as a size above one.
 */
export function faultyDependency(script: Fault[] = []) {
  const applied = new Set<string>();
  const state = { calls: 0 };

  async function call(effectId: string): Promise<string> {
    state.calls++;
    const fault = script.shift();
    // Answers long after the caller's timeout; the ref'd timer keeps Node alive.
    if (fault === "hang") return new Promise<string>((r) => setTimeout(() => r(effectId), 500));
    if (fault === "lost_reply") {
      applied.add(effectId);
      throw new HttpStatusError(504, "gateway timeout");
    }
    if (fault) {
      throw Object.assign(new HttpStatusError(fault.status, `injected ${fault.status}`), {
        retryAfterMs: fault.retryAfterMs,
      });
    }
    applied.add(effectId);
    return effectId;
  }

  return { call, applied, state, script };
}
