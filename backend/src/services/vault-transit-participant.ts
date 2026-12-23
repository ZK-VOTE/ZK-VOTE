import { readFile, stat } from "node:fs/promises";
import type { ThresholdParticipant } from "./threshold-relayer-signer.js";

/** Vault Transit Ed25519 participant; a separate Vault key/mount is expected per custodian. */
export class VaultTransitParticipant implements ThresholdParticipant {
  readonly backend = "vault" as const;

  constructor(
    readonly id: string,
    readonly publicKey: string,
    private readonly address: string,
    private readonly keyName: string,
    private readonly tokenFile: string,
    private readonly timeoutMs = 5_000,
  ) {
    const url = new URL(address);
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "::1"].includes(url.hostname)) {
      throw new Error("Vault Transit must use HTTPS outside loopback");
    }
    if (!id || !keyName || !tokenFile || timeoutMs <= 0) {
      throw new Error("Vault Transit participant configuration is incomplete");
    }
  }

  async signHash(hash: Buffer): Promise<Buffer> {
    if (hash.length !== 32) {
      throw new Error("Vault Transit participant accepts only 32-byte Stellar transaction hashes");
    }
    const tokenStat = await stat(this.tokenFile);
    if ((tokenStat.mode & 0o077) !== 0) {
      throw new Error("Vault token file must not be accessible by group or other users");
    }
    const token = (await readFile(this.tokenFile, "utf8")).trim();
    if (!token) throw new Error("Vault token file is empty");

    const response = await fetch(
      `${this.address.replace(/\/$/, "")}/v1/transit/sign/${encodeURIComponent(this.keyName)}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vault-token": token,
        },
        body: JSON.stringify({ input: hash.toString("base64") }),
        signal: AbortSignal.timeout(this.timeoutMs),
      },
    );
    if (!response.ok) {
      // Never include the response body: some proxies echo request headers.
      throw new Error(`Vault Transit signing failed with HTTP ${response.status}`);
    }
    const payload = await response.json() as {
      data?: { signature?: unknown };
    };
    const encoded = payload.data?.signature;
    if (typeof encoded !== "string" || !/^vault:v\d+:[A-Za-z0-9+/=]+$/.test(encoded)) {
      throw new Error("Vault Transit returned a malformed signature envelope");
    }
    const signature = Buffer.from(encoded.split(":").at(-1)!, "base64");
    if (signature.length !== 64) {
      throw new Error("Vault Transit did not return a 64-byte Ed25519 signature");
    }
    return signature;
  }
}