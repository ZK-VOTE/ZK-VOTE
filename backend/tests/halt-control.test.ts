/** Guardian halt control plane (#1100): state decoding, authorization, audit. */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import * as StellarSdk from "@stellar/stellar-sdk";
import {
  assertHaltActionAllowed,
  createHaltControl,
  decodeHaltState,
  HaltActionError,
  type HaltState,
} from "../src/services/haltControl.js";
import { createHaltRouter } from "../src/routes/halt.js";

const { xdr, nativeToScVal, Address, Keypair } = StellarSdk;
const guardian = Keypair.random().publicKey();
const signerA = Keypair.random().publicKey();
const signerB = Keypair.random().publicKey();
const outsider = Keypair.random().publicKey();
const contractId = StellarSdk.StrKey.encodeContract(Buffer.alloc(32, 7));

const variant = (name: string) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name)]);
const entry = (name: string, val: StellarSdk.xdr.ScVal) =>
  new xdr.ScMapEntry({ key: variant(name), val });
const addresses = (list: string[]) =>
  xdr.ScVal.scvVec(list.map((a) => Address.fromString(a).toScVal()));
const field = (name: string, val: StellarSdk.xdr.ScVal) =>
  new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val });
const u64 = (n: number) => nativeToScVal(n, { type: "u64" });

function haltStorage(ratified: boolean) {
  return [
    entry("Guardian", Address.fromString(guardian).toScVal()),
    entry("HaltQuorumSigners", addresses([signerA, signerB])),
    entry("HaltQuorumThreshold", nativeToScVal(2, { type: "u32" })),
    entry("HaltRatificationApprovals", addresses([signerA])),
    entry(
      "HaltState",
      xdr.ScVal.scvMap([
        field("activated_at", u64(100)),
        field("activated_by", Address.fromString(guardian).toScVal()),
        field("expires_at", u64(200)),
        field("ratified", xdr.ScVal.scvBool(ratified)),
        field("reason", nativeToScVal("incident", { type: "string" })),
        field("tiers", nativeToScVal(3, { type: "u32" })),
      ]),
    ),
  ];
}

const status = (state: HaltState, action: "activate" | "ratify" | "resume", who: string) => {
  try {
    assertHaltActionAllowed(state, action, who);
    return 200;
  } catch (err) {
    return (err as HaltActionError).status;
  }
};

describe("halt state and authorization (#1100)", () => {
  it("decodes quorum, approvals and expiry from instance storage", () => {
    const state = decodeHaltState(haltStorage(false), 150);
    assert.equal(state.guardian, guardian);
    assert.deepEqual(state.signers, [signerA, signerB]);
    assert.equal(state.threshold, 2);
    assert.deepEqual(state.ratifyApprovals, [signerA]);
    assert.equal(state.halt?.tiers, 3);
    assert.equal(state.halt?.expired, false);
    assert.equal(decodeHaltState(haltStorage(false), 200).halt?.expired, true);
    assert.equal(decodeHaltState(haltStorage(true), 999).halt?.expired, false);
  });

  it("mirrors the contract's allow and deny rules", () => {
    const fast = decodeHaltState(haltStorage(false), 150);
    assert.equal(status(fast, "activate", guardian), 200);
    assert.equal(status(fast, "activate", outsider), 403);
    assert.equal(status(fast, "ratify", signerB), 200);
    assert.equal(status(fast, "ratify", signerA), 409);
    assert.equal(status(fast, "ratify", outsider), 403);
    assert.equal(status(fast, "resume", guardian), 200);
    assert.equal(status(fast, "resume", signerA), 403);

    const durable = decodeHaltState(haltStorage(true), 150);
    assert.equal(status(durable, "resume", guardian), 403);
    assert.equal(status(durable, "resume", signerA), 200);
    assert.equal(status(durable, "ratify", signerB), 409);
  });
});

describe("halt routes (#1100)", () => {
  const control = createHaltControl({
    server: {
      getContractData: async () => ({
        val: {
          contractData: () => ({
            val: () => ({ instance: () => ({ storage: () => haltStorage(false) }) }),
          }),
        },
      }),
    },
    votingContractId: contractId,
    networkPassphrase: StellarSdk.Networks.TESTNET,
    callWithTimeout: (fn) => fn(),
  });

  function app() {
    const audits: any[] = [];
    const server = express();
    server.use(express.json());
    server.use(
      createHaltRouter({
        control,
        waitForTransaction: async () => ({ status: "SUCCESS" }),
        audit: (a) => audits.push(a),
        guards: [],
      }),
    );
    return { server, audits };
  }

  it("rejects and audits a non-guardian", async () => {
    const { server, audits } = app();
    const res = await request(server)
      .post("/voting/halt/build")
      .send({ action: "activate", signer: outsider, tiers: 1, reason: "x" });
    assert.equal(res.status, 403);
    assert.equal(audits[0].action, "halt_activate_build");
    assert.equal(audits[0].statusCode, 403);
  });

  it("rejects and audits invalid tier masks", async () => {
    for (const tiers of [0, 8]) {
      const { server, audits } = app();
      const res = await request(server)
        .post("/voting/halt/build")
        .send({ action: "activate", signer: guardian, tiers, reason: "x" });
      assert.equal(res.status, 400);
      assert.equal(audits[0].statusCode, 400);
    }
  });

  it("refuses to relay anything but a halt call on the voting contract", async () => {
    const source = new StellarSdk.Account(outsider, "1");
    const tx = new StellarSdk.TransactionBuilder(source, {
      fee: "100",
      networkPassphrase: StellarSdk.Networks.TESTNET,
    })
      .addOperation(new StellarSdk.Contract(contractId).call("unpause"))
      .setTimeout(30)
      .build();
    const { server, audits } = app();
    const res = await request(server).post("/voting/halt/submit").send({ signedXdr: tx.toXDR() });
    assert.equal(res.status, 400);
    assert.equal(audits[0].statusCode, 400);
  });
});
