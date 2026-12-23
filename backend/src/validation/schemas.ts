// @ts-nocheck
/**
 * Zod Validation Schemas
 *
 * Type-safe request validation for all API endpoints.
 * Includes BN254 field validation for ZK proof inputs.
 */

import { z } from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { ALLOWED_IMAGE_MIMES, BN254_MODULUS } from "../config.js";
import { BN254_FQ_MODULUS } from "../types/index.js";
import { detectConfusableMixedScript } from "../utils/confusables.js";
import proposalTemplateRegistry from "./proposal-template-registry.json" with { type: "json" };
import {
  MEMO_OVERRIDE_MIN_REASON_LENGTH,
  sameMemo,
  validateHashMemo,
  validateTextMemo,
} from "./memo-policy.js";

// The payment schemas below call .openapi() at module load. openapi.ts also
// extends zod, but ESM evaluates this module first whenever something imports
// it directly (routes, tests), so extend here too. Idempotent (#750).
extendZodWithOpenApi(z);

async function fileTypeFromBuffer(
  buffer: Buffer,
): Promise<{ mime: string; ext: string } | null> {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return { mime: "image/gif", ext: "gif" };
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  const text = buffer.subarray(0, 256).toString("utf8");
  if (text.includes("<svg") || text.includes("<?xml")) {
    return { mime: "image/svg+xml", ext: "svg" };
  }
  return null;
}

const ALLOWED_IMAGE_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIMES);

// ============================================
// IPFS IMAGE UPLOAD SECURITY SCHEMA
// ============================================

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MiB
export const MAX_IMAGE_DIMENSION = 4096;
const MAX_IMAGE_PIXELS = MAX_IMAGE_DIMENSION * MAX_IMAGE_DIMENSION;

export const imageUploadMulterLimits = {
  fileSize: MAX_IMAGE_UPLOAD_BYTES,
  files: 1,
} as const;

const IMAGE_DANGEROUS_PATTERNS = [
  /<\s*(script|iframe|object|embed|svg|math)[\s>]/i,
  /<\?php/i,
  /<!DOCTYPE\s+html/i,
  /%PDF/i,
  /onerror\s*=/i,
] as const;

async function hasMalwareIndicators(buffer: Buffer): Promise<boolean> {
  const text = buffer.toString("latin1");
  return IMAGE_DANGEROUS_PATTERNS.some((pattern) => pattern.test(text));
}

export const imageUploadSchema = z
  .object({
    fieldname: z.string().optional(),
    originalname: z.string().max(255).optional(),
    encoding: z.string().optional(),
    mimetype: z.string().min(1),
    size: z.number().int().min(1).max(MAX_IMAGE_UPLOAD_BYTES),
    buffer: z.instanceof(Buffer),
  })
  .superRefine(async (file, ctx) => {
    try {
      const claimedMime = file.mimetype.toLowerCase();
      const detected = await fileTypeFromBuffer(file.buffer);
      if (!detected) {
        ctx.addIssue({
          code: "custom",
          message: "Upload is not a valid JPEG, PNG, GIF, or WebP image",
        });
        return;
      }
      if (
        detected.mime === "image/svg+xml" ||
        claimedMime === "image/svg+xml"
      ) {
        ctx.addIssue({
          code: "custom",
          message: "SVG uploads are not allowed",
        });
        return;
      }
      if (!ALLOWED_IMAGE_MIME_SET.has(detected.mime)) {
        ctx.addIssue({
          code: "custom",
          message: "Upload is not a valid JPEG, PNG, GIF, or WebP image",
        });
        return;
      }
      if (detected.mime !== claimedMime) {
        ctx.addIssue({
          code: "custom",
          message: "Declared file type does not match actual file content",
        });
        return;
      }
      if (await hasMalwareIndicators(file.buffer)) {
        ctx.addIssue({
          code: "custom",
          message: "Image contains embedded script or polyglot markers",
        });
        return;
      }
      const metadata = await sharp(file.buffer, {
        failOn: "error",
        animated: true,
        limitInputPixels: MAX_IMAGE_PIXELS,
      }).metadata();
      if (!metadata.width || !metadata.height) {
        ctx.addIssue({
          code: "custom",
          message: "Could not read image dimensions",
        });
        return;
      }
      if (
        metadata.width > MAX_IMAGE_DIMENSION ||
        metadata.height > MAX_IMAGE_DIMENSION
      ) {
        ctx.addIssue({
          code: "custom",
          message: `Image dimensions must not exceed ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION}px`,
        });
      }
    } catch {
      ctx.addIssue({
        code: "custom",
        message: "Invalid or corrupted image file",
      });
    }
  })
  .transform(async (file) => {
    const detected = await fileTypeFromBuffer(file.buffer);
    const metadata = await sharp(file.buffer, {
      failOn: "error",
      animated: true,
      limitInputPixels: MAX_IMAGE_PIXELS,
    }).metadata();
    const sanitizedBuffer = await sharp(file.buffer, {
      failOn: "error",
      animated: true,
      limitInputPixels: MAX_IMAGE_PIXELS,
    })
      .rotate()
      .toBuffer();
    return {
      ...file,
      detectedMime: detected?.mime ?? file.mimetype,
      width: metadata.width,
      height: metadata.height,
      sha256: createHash("sha256").update(file.buffer).digest("hex"),
      sanitizedBuffer,
    };
  });

// ============================================
// PRIMITIVE VALIDATORS
// ============================================

/**
 * Hex string validator (with optional 0x prefix)
 */
const hexString = (maxHexChars: number) =>
  z.string().refine(
    (val) => {
      const hex = val.startsWith("0x") ? val.slice(2) : val;
      if (hex.length > maxHexChars) return false;
      return /^[0-9a-fA-F]*$/.test(hex);
    },
    { message: `Must be a valid hex string (max ${maxHexChars} chars)` },
  );

/**
 * BN254 field element - hex string less than field modulus
 */
export const bn254Field = z.string().refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    if (hex.length === 0 || hex.length > 64) return false;
    if (!/^[0-9a-fA-F]*$/.test(hex)) return false;
    try {
      const value = BigInt("0x" + hex);
      return value < BN254_SCALAR_FIELD;
    } catch {
      return false;
    }
  },
  { message: "Must be a valid hex string < BN254 field modulus" },
);

/**
 * BN254 field element — anonymous-path variant.
 * Uses a single generic message so a probing relayer cannot learn which
 * sub-check (format / length / modulus bound) tripped.
 */
const bn254FieldAnon = z.string().refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    if (hex.length === 0 || hex.length > 64) return false;
    if (!/^[0-9a-fA-F]*$/.test(hex)) return false;
    try {
      const value = BigInt("0x" + hex);
      return value < BN254_MODULUS;
    } catch {
      return false;
    }
  },
  { message: "Invalid submission" },
);

/**
 * Groth16 proof component validators
 *
 * BN254 Point Encoding (CAP-74 / EIP-196/197):
 * - G1 (a, c): 64 bytes (128 hex chars) = be_bytes(X) || be_bytes(Y)
 * - G2 (b): 128 bytes (256 hex chars) = be_bytes(X_c1) || be_bytes(X_c0) || be_bytes(Y_c1) || be_bytes(Y_c0)
 *
 * Point at infinity is (0, 0) for both G1 and G2, serialized as all zeros.
 * In a valid Groth16 proof, A, B, and C must NOT be the point at infinity.
 * Additional curve membership validation is performed on-chain by the host functions.
 */
/**
 * Splits a padded, even-length hex string into `count` equal-size
 * coordinates and checks each is a valid BN254 base-field (Fq) element
 * (i.e. < BN254_FQ_MODULUS). This rejects obviously-malformed proof
 * coordinates before they ever reach the relayer or chain (#167); it does
 * NOT perform curve/subgroup membership verification — that remains the
 * Soroban host's job at proof-verification time (see module comment above).
 */
function coordinatesInFieldRange(paddedHex: string, count: number): boolean {
  // Non-hex input (e.g. a malformed proof from a client) must fail validation
  // cleanly instead of throwing a SyntaxError out of BigInt() (#172).
  if (!/^[0-9a-fA-F]+$/.test(paddedHex)) return false;
  const coordHexLen = paddedHex.length / count;
  for (let i = 0; i < count; i++) {
    const coordHex = paddedHex.slice(i * coordHexLen, (i + 1) * coordHexLen);
    if (BigInt("0x" + coordHex) >= BN254_FQ_MODULUS) return false;
  }
  return true;
}

const proofA = hexString(128).refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    const padded = hex.padStart(128, "0");
    // G1 point at infinity (all zeros) is invalid for proof.a
    if (/^0*$/.test(padded)) return false;
    return coordinatesInFieldRange(padded, 2); // X, Y
  },
  {
    message:
      "proof.a cannot be all zeros (point at infinity), and each coordinate must be a valid Fq element",
  },
);

const proofB = hexString(256).refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    const padded = hex.padStart(256, "0");
    // G2 point at infinity (all zeros) is invalid for proof.b
    // Note: G2 has 4 field elements (X_c1, X_c0, Y_c1, Y_c0), all must be non-zero collectively
    if (/^0*$/.test(padded)) return false;
    return coordinatesInFieldRange(padded, 4); // X_c1, X_c0, Y_c1, Y_c0
  },
  {
    message:
      "proof.b cannot be all zeros (point at infinity), and each coordinate must be a valid Fq element",
  },
);

const proofC = hexString(128).refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    const padded = hex.padStart(128, "0");
    // G1 point at infinity (all zeros) is invalid for proof.c
    if (/^0*$/.test(padded)) return false;
    return coordinatesInFieldRange(padded, 2); // X, Y
  },
  {
    message:
      "proof.c cannot be all zeros (point at infinity), and each coordinate must be a valid Fq element",
  },
);

/**
 * Anonymous-path variants — single generic message per component so a
 * probing relayer cannot distinguish "all zeros" from "coordinate out of
 * range" from "invalid hex length".
 */
const proofAAnon = hexString(128).refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    const padded = hex.padStart(128, "0");
    if (/^0*$/.test(padded)) return false;
    return coordinatesInFieldRange(padded, 2);
  },
  { message: "Invalid submission" },
);

const proofBAnon = hexString(256).refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    const padded = hex.padStart(256, "0");
    if (/^0*$/.test(padded)) return false;
    return coordinatesInFieldRange(padded, 4);
  },
  { message: "Invalid submission" },
);

const proofCAnon = hexString(128).refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    const padded = hex.padStart(128, "0");
    if (/^0*$/.test(padded)) return false;
    return coordinatesInFieldRange(padded, 2);
  },
  { message: "Invalid submission" },
);

/**
 * Groth16 proof object
 */
export const groth16Proof = z.object({
  a: proofA,
  b: proofB,
  c: proofC,
});

/**
 * Groth16 proof object — anonymous-path variant.
 * Uses the generic-message component validators above so no single
 * sub-check leak is exposed to a probing relayer.
 */
export const groth16ProofAnon = z.object(
  {
    a: proofAAnon,
    b: proofBAnon,
    c: proofCAnon,
  },
  {
    errorMap: () => ({ message: "Invalid submission" }),
  },
);

// ============================================
// ROUTE PARAMETER VALIDATORS
// ============================================

/**
 * Positive integer validator for DAO/Proposal/Comment IDs
 */
export const positiveInteger = z
  .string()
  .pipe(
    z.coerce
      .number()
      .positive("Must be a positive integer")
      .int("Must be an integer")
      .max(Number.MAX_SAFE_INTEGER, "Value too large"),
  );

/**
 * IPFS CID validator (CIDv0 or CIDv1 or plain text <= 64 chars matching contract allowance)
 */
export const ipfsCid = z.string().refine(
  (val) => {
    if (typeof val !== "string") return false;
    const trimmed = val.trim();
    if (!trimmed) return true; // Contract allows empty content_cid
    if (/[/?#\s\0\r\n\t]/.test(trimmed)) return false;
    // Contract limit is MAX_CID_LEN = 64
    if (trimmed.length > 64) return false;
    // CIDv0: Qm + 44 base58 chars (exact length)
    if (/^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(trimmed)) return true;
    // CIDv1: bafy/bafk + base32 content (59+ chars)
    if (
      (trimmed.startsWith("bafy") || trimmed.startsWith("bafk")) &&
      trimmed.length >= 59
    ) {
      const content = trimmed.slice(4);
      return /^[a-z2-7]+$/.test(content);
    }
    // Allow valid contract-compatible identifiers up to 64 chars
    return /^[a-zA-Z0-9._-]+$/.test(trimmed);
  },
  { message: "Invalid IPFS CID format (must be valid CID or contract-legal string <= 64 chars)" },
);

/**
 * DAO name schema matching on-chain MAX_DAO_NAME_LEN = 24 bytes and Unicode NFC normalization.
 * Rejects zero-width characters, control characters, and inputs exceeding 24 UTF-8 bytes.
 */
export const daoNameSchema = z
  .string()
  .transform((val) => val.normalize("NFC"))
  .refine(
    (val) => {
      if (!val || val.trim().length === 0) return false;
      // Disallow zero-width characters, control characters, invisible joiners
      if (/[\u200B-\u200D\uFEFF\u0000-\u001F\u007F-\u009F]/.test(val)) return false;
      // On-chain Soroban contract checks name.len() <= 24 (byte count)
      const byteLen = Buffer.byteLength(val, "utf8");
      return byteLen >= 1 && byteLen <= 24 && val.length <= 24;
    },
    { message: "DAO name must be 1-24 characters (max 24 UTF-8 bytes) without control or zero-width characters" },
  )
  .refine((val) => !detectConfusableMixedScript(val).confusable, {
    message:
      "DAO name mixes Latin letters with visually-identical characters from another script",
  });

/**
 * Proposal title schema matching on-chain MAX_TITLE_LEN = 100 bytes and Unicode NFC normalization.
 * Rejects zero-width characters, control characters, and inputs exceeding 100 UTF-8 bytes.
 */
export const proposalTitleSchema = z
  .string()
  .transform((val) => val.normalize("NFC"))
  .refine(
    (val) => {
      if (!val || val.trim().length === 0) return false;
      if (/[\u200B-\u200D\uFEFF\u0000-\u001F\u007F-\u009F]/.test(val)) return false;
      // On-chain Soroban contract checks title.len() <= 100 (byte count)
      const byteLen = Buffer.byteLength(val, "utf8");
      return byteLen >= 1 && byteLen <= 100;
    },
    { message: "Proposal title must be 1-100 UTF-8 bytes without control or zero-width characters" },
  );

/**
 * Proposal end_time schema matching on-chain voting/src/lib.rs:2320-2325:
 * Must be a future Unix timestamp (in seconds).
 */
export const proposalEndTimeSchema = z.coerce
  .number()
  .int("end_time must be an integer timestamp")
  .positive("end_time must be positive")
  .refine(
    (val) => val > Math.floor(Date.now() / 1000),
    { message: "Proposal end_time must be in the future" },
  );

/**
 * Hex string validator for nullifiers (64 hex chars max)
 */
export const nullifierHex = z.string().refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    if (hex.length === 0 || hex.length > 64) return false;
    return /^[0-9a-fA-F]*$/.test(hex);
  },
  { message: "Must be a valid hex string (max 64 chars)" },
);

/**
 * Commitment hash validator (64 hex chars)
 */
export const commitmentHash = z.string().refine(
  (val) => {
    const hex = val.startsWith("0x") ? val.slice(2) : val;
    return hex.length === 64 && /^[0-9a-fA-F]*$/.test(hex);
  },
  { message: "Must be a 64-character hex string" },
);

// ============================================
// ROUTE PARAMETER SCHEMAS
// ============================================

/**
 * Parameter schema for routes with :daoId
 */
export const daoParamsSchema = z.object({
  daoId: positiveInteger,
});

/**
 * Parameter schema for routes with :daoId and :proposalId
 */
export const proposalParamsSchema = z.object({
  daoId: positiveInteger,
  proposalId: positiveInteger,
});

/**
 * Parameter schema for routes with :daoId, :proposalId, and :commentId
 */
export const commentParamsSchema = z.object({
  daoId: positiveInteger,
  proposalId: positiveInteger,
  commentId: positiveInteger,
});

/**
 * Parameter schema for routes with :cid
 */
export const cidParamsSchema = z.object({
  cid: ipfsCid,
});

/**
 * Parameter schema for routes with :daoId, :proposalId, and :nullifier
 */
export const nullifierParamsSchema = z.object({
  daoId: positiveInteger,
  proposalId: positiveInteger,
  nullifier: nullifierHex,
});

/**
 * Parameter schema for routes with :commitment
 */
export const commitmentParamsSchema = z.object({
  commitment: commitmentHash,
});

/**
 * Parameter schema for routes with :archiveId
 */
export const archiveParamsSchema = z.object({
  archiveId: positiveInteger,
});

/**
 * Stellar address validator
 */
export const stellarAddress = z
  .string()
  .regex(/^G[A-Z2-7]{55}$/, "Invalid Stellar address format");

/**
 * Stellar contract ID validator
 */
export const contractAddress = z
  .string()
  .regex(/^C[A-Z2-7]{55}$/, "Invalid Stellar contract ID format");

/**
 * Transaction hash validator (64 hex chars)
 */
export const txHash = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/, "Invalid transaction hash format");

// ============================================
// PROOF COMMITMENT SCHEMA
// ============================================

export const commitSchema = z.object({
  daoId: z.number().int().nonnegative("daoId must be a non-negative integer"),
  proposalId: z
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
  nullifier: bn254Field,
  commitmentHash: commitmentHash,
  timestamp: z.number().int().positive("timestamp must be a positive integer"),
  // Optional proof allows the relayer to compute/store a canonical proof hash
  // at commit time for anti-malleability replay protection (#1080). Backward
  // compatible: older clients may omit it.
  proof: z.unknown().optional(),
  // walletAddress intentionally omitted — client-supplied wallets were never
  // verified against the proof and created nullifier→wallet linkage (#644).
});

export type CommitRequest = z.infer<typeof commitSchema>;

// ============================================
// MEMBERSHIP REGISTRATION SCHEMA (#371)
// ============================================

/**
 * Membership commitment registration request body.
 * `caller` is the Stellar address of the member registering (used as the
 * per-member rate-limit key on the backend and auth'd on-chain).
 */
export const membershipRegisterSchema = z.object({
  daoId: z.number().int().nonnegative("daoId must be a non-negative integer"),
  commitment: bn254Field,
  caller: z
    .string()
    .regex(/^G[A-Z2-7]{55}$/, "caller must be a valid Stellar address"),
});

export type MembershipRegisterRequest = z.infer<
  typeof membershipRegisterSchema
>;

// ============================================
// BLIND SIGNATURE REQUEST SCHEMA (#122)
// ============================================

export const blindSignRequestSchema = z.object({
  daoId: z.number().int().nonnegative("daoId must be a non-negative integer"),
  blindedValue: z.string().refine(
    (val) => {
      const hex = val.startsWith("0x") ? val.slice(2) : val;
      if (hex.length === 0 || hex.length > 512) return false;
      return /^[0-9a-fA-F]+$/.test(hex);
    },
    { message: "blindedValue must be a valid hex string (max 512 chars)" },
  ),
  caller: z
    .string()
    .regex(/^G[A-Z2-7]{55}$/, "caller must be a valid Stellar address"),
});

export type BlindSignRequest = z.infer<typeof blindSignRequestSchema>;

// ============================================
// VOTE SCHEMA
// ============================================

export const voteSchema = z
  .object({
    daoId: z.number().int().nonnegative("daoId must be a non-negative integer"),
    proposalId: z
      .number()
      .int()
      .nonnegative("proposalId must be a non-negative integer"),
    choice: z.boolean({
      required_error: "choice is required",
      invalid_type_error: "choice must be a boolean",
    }),
    nullifier: bn254FieldAnon.optional(),
    root: bn254FieldAnon.optional(),
    proof: groth16ProofAnon.optional(),
    redundantProof: groth16ProofAnon.optional(),
    nonce: z.string().optional(),
    timestamp: z.number().int().optional(),
    encryptedPayload: z.union([z.string(), z.record(z.unknown())]).optional(),
    // Identity fields are forbidden via .strict() — voterPublicKey /
    // voterSignature / walletAddress must not appear beside the ZK proof (#644).
    sponsor: z.enum(["relayer", "voter"]).optional(),
    feePayer: stellarAddress.optional(),
    feeBudgetStroops: z.coerce
      .number()
      .int()
      .positive("feeBudgetStroops must be a positive integer")
      .max(1_000_000, "feeBudgetStroops exceeds the allowed relay cap")
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.encryptedPayload || (data.nullifier && data.root && data.proof),
    {
      message: "Invalid submission",
    },
  );

export type VoteRequest = z.infer<typeof voteSchema>;

// ============================================
// BATCHED VOTE SCHEMA (#90)
// ============================================

/**
 * Upper bound on a submitted batch.
 *
 * Mirrors `MAX_VOTE_BATCH` in the voting contract, which is
 * `zkvote_groth16::batch::MAX_BATCH_SIZE`. Rejecting an oversized batch here
 * saves a round trip to a simulation that would panic anyway.
 */
export const MAX_VOTE_BATCH = 64;

/**
 * One vote inside a batch.
 *
 * Unlike a single vote there is no `encryptedPayload` variant: the relayer has
 * to see every nullifier to reject a batch that repeats one, and the contract
 * verifies the whole batch under one aggregated pairing check, so a partially
 * opaque batch could not be assembled.
 */
export const batchVoteSchema = z.object({
  choice: z.boolean({
    required_error: "choice is required",
    invalid_type_error: "choice must be a boolean",
  }),
  nullifier: bn254Field,
  root: bn254Field,
  proof: groth16Proof,
});

export const voteBatchSchema = z
  .object({
    daoId: z.number().int().nonnegative("daoId must be a non-negative integer"),
    proposalId: z
      .number()
      .int()
      .nonnegative("proposalId must be a non-negative integer"),
    votes: z
      .array(batchVoteSchema)
      .min(1, "votes must contain at least one vote")
      .max(
        MAX_VOTE_BATCH,
        `votes must contain at most ${MAX_VOTE_BATCH} votes`,
      ),
  })
  .refine(
    (data) =>
      new Set(data.votes.map((v) => v.nullifier)).size === data.votes.length,
    {
      message: "votes contains a duplicate nullifier",
      path: ["votes"],
    },
  );

export type VoteBatchRequest = z.infer<typeof voteBatchSchema>;

// ============================================
// ANONYMOUS COMMENT SCHEMA
// ============================================

export const anonymousCommentSchema = z.object(
  {
    daoId: z.number().int().nonnegative("daoId must be a non-negative integer"),
    proposalId: z
      .number()
      .int()
      .nonnegative("proposalId must be a non-negative integer"),
    contentCid: z.string().refine(
      (val) => {
        if (!val || typeof val !== "string") return false;
        const trimmed = val.trim();
        if (/[/?\\#\s\0\r\n\t]/.test(trimmed)) return false;
        if (/^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(trimmed)) return true;
        if (
          (trimmed.startsWith("bafy") || trimmed.startsWith("bafk")) &&
          trimmed.length >= 59 &&
          trimmed.length <= 64
        )
          return true;
        // Plaintext or backwards compatibility up to contract MAX_CID_LEN
        return trimmed.length > 0 && trimmed.length <= 64;
      },
      { message: "Invalid submission" },
    ),
    parentId: z.number().int().nonnegative().nullable().optional(),
    voteChoice: z.boolean({
      required_error: "Invalid submission",
      invalid_type_error: "Invalid submission",
    }),
    nullifier: bn254FieldAnon,
    root: bn254FieldAnon,
    proof: groth16ProofAnon,
    serverId: z.string().optional(),
    workNonce: z.string().optional(),
  },
  {
    errorMap: () => ({ message: "Invalid submission" }),
  },
);

export type AnonymousCommentRequest = z.infer<typeof anonymousCommentSchema>;

// ============================================
// COMMENT EDIT/DELETE SCHEMAS
// ============================================

export const editCommentSchema = z.object({
  daoId: z.number().int().nonnegative(),
  proposalId: z.number().int().nonnegative(),
  commentId: z.number().int().nonnegative(),
  newContentCid: ipfsCid,
  author: stellarAddress,
});

export type EditCommentRequest = z.infer<typeof editCommentSchema>;

export const deleteCommentSchema = z.object({
  daoId: z.number().int().nonnegative(),
  proposalId: z.number().int().nonnegative(),
  commentId: z.number().int().nonnegative(),
  author: stellarAddress,
});

export type DeleteCommentRequest = z.infer<typeof deleteCommentSchema>;

// ============================================
// ANTI-SPAM: FLAG SCHEMA
// ============================================

export const flagCommentSchema = z.object(
  {
    daoId: z.number().int().nonnegative("daoId must be a non-negative integer"),
    proposalId: z
      .number()
      .int()
      .nonnegative("proposalId must be a non-negative integer"),
    commentId: z
      .number()
      .int()
      .nonnegative("commentId must be a non-negative integer"),
    flaggerCommitment: bn254FieldAnon,
    flaggerNullifier: bn254FieldAnon,
    serverId: z.string(),
    workNonce: z.string(),
  },
  {
    errorMap: () => ({ message: "Invalid submission" }),
  },
);

export type FlagCommentRequest = z.infer<typeof flagCommentSchema>;

// ============================================
// ANTI-SPAM: CHALLENGE SCHEMA
// ============================================

export const challengeQuerySchema = z.object({
  commitment: bn254Field,
});

// ============================================
// EVENT SCHEMAS
// ============================================

export const manualEventSchema = z.object({
  daoId: z.number().int().nonnegative(),
  type: z.string().min(1, "type is required"),
  data: z.record(z.unknown()).optional(),
});

export type ManualEventRequest = z.infer<typeof manualEventSchema>;

export const notifyEventSchema = z.object({
  daoId: z.number().int().nonnegative(),
  type: z.string().min(1, "type is required"),
  data: z.record(z.unknown()).optional(),
  txHash: txHash,
});

export type NotifyEventRequest = z.infer<typeof notifyEventSchema>;

// ============================================
// IPFS METADATA SCHEMAS
// ============================================

export const proposalMetadataSchema = z
  .object({
    // ZV-128: preserve template provenance and reject stale/unknown versions.
    template: z.object({
      id: z.string().min(1),
      version: z.number().int().positive(),
    }).superRefine((template, ctx) => {
      const known = proposalTemplateRegistry.templates.some(
        (record) => record.id === template.id && record.version === template.version,
      );
      if (!known) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Unknown or unsupported proposal template version",
          path: ["version"],
        });
      }
    }).optional(),
    version: z.literal(1, {
      errorMap: () => ({ message: "version must be 1" }),
    }),
    body: z.string().max(100000, "body too large (max 100KB)"),
    videoUrl: z
      .string()
      .regex(
        /^https?:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com)\/.+$/i,
        "Invalid video URL. Only YouTube and Vimeo URLs are allowed.",
      )
      .optional(),
  })
  .passthrough(); // Allow additional fields

export type ProposalMetadata = z.infer<typeof proposalMetadataSchema>;

export const commentMetadataSchema = z
  .object({
    version: z.literal(1),
    body: z.string().max(10000, "body too large (max 10KB)"),
    createdAt: z.string().datetime().optional(),
  })
  .passthrough();

export type CommentMetadata = z.infer<typeof commentMetadataSchema>;

// ============================================
// QUERY PARAMETER SCHEMAS
// ============================================

const MAX_PAGE_SIZE = 500;
const DEFAULT_PAGE_SIZE = 100;

export const limitOffsetPaginationSchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).default(0),
});

export const cursorPaginationSchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
  cursor: z.string().optional(),
});

export const eventsQuerySchema = cursorPaginationSchema.extend({
  types: z
    .string()
    .optional()
    .transform((val) => val?.split(",").filter(Boolean) || null),
  orderBy: z
    .enum(["id", "timestamp", "ledger", "type", "verified", "created_at"])
    .default("timestamp"),
  orderDirection: z.enum(["ASC", "DESC"]).default("DESC"),
  cursorField: z.enum(["id", "ledger", "timestamp"]).default("id"),
});

/**
 * `GET /daos` pages on limit/offset but advertises the next page as the opaque
 * `pagination.cursor` string. Clients echo that value straight back, so `cursor`
 * is accepted as an alias for `offset` and folded into it here; an unparseable
 * cursor is rejected as a 400 rather than silently restarting from page one.
 */
export const daosQuerySchema = limitOffsetPaginationSchema
  .extend({
    user: stellarAddress.optional(),
    /** Free-text search against DAO name (case-insensitive substring match) */
    search: z.string().min(1).max(100).optional(),
    /** Filter by membership type: open | closed */
    membershipType: z.enum(["open", "closed"]).optional(),
    cursor: z.coerce.number().int().min(0).optional(),
  })
  .transform(({ cursor, offset, ...rest }) => ({
    ...rest,
    offset: cursor ?? offset,
  }));

// ============================================
// PROPOSAL SEARCH / FILTER SCHEMA (issue #377)
// ============================================

/**
 * Query-string schema for the GET /proposals/:daoId endpoint.
 *
 * - `status`  : filter by proposal lifecycle state (active / closed / all)
 * - `search`  : free-text substring match on proposal title stored in event data
 * - `limit`   : page size (1 – 500, default 100)
 * - `offset`  : zero-based page start
 */
export const proposalsQuerySchema = limitOffsetPaginationSchema.extend({
  status: z.enum(["active", "closed", "all"]).default("all"),
  search: z.string().min(1).max(100).optional(),
});

export const commentCountQuerySchema = limitOffsetPaginationSchema.extend({
  types: z
    .string()
    .optional()
    .transform((val) => val?.split(",").filter(Boolean) || null),
});

export const commentNonceQuerySchema = z.object({
  commitment: bn254Field,
});

// ============================================
// VOTE-TO-EARN CLAIM SCHEMA
// ============================================

export const claimSchema = z.object(
  {
    daoId: z.number().int().nonnegative("daoId must be a non-negative integer"),
    proposalId: z
      .number()
      .int()
      .nonnegative("proposalId must be a non-negative integer"),
    voteNullifier: bn254FieldAnon,
    claimNullifier: bn254FieldAnon,
    root: bn254FieldAnon,
    proof: groth16ProofAnon,
  },
  {
    errorMap: () => ({ message: "Invalid submission" }),
  },
);

export type ClaimRequest = z.infer<typeof claimSchema>;

// ============================================
// BRIDGE VOTE SCHEMA
// ============================================

export const bridgeVoteSchema = z.object({
  daoId: z.number().int().positive(),
  proposalId: z.number().int().positive(),
  voteChoice: z.number().int().min(0).max(1),
  nullifier: z.string().regex(/^0x[0-9a-fA-F]{1,64}$/),
  voteRoot: z.string().regex(/^0x[0-9a-fA-F]{1,64}$/),
  sbtRoot: z.string().regex(/^0x[0-9a-fA-F]{1,64}$/),
  /** Field element encoding of the SBT contract address (public signal 0) */
  sbtContractAddr: z.string().regex(/^0x[0-9a-fA-F]{1,64}$/),
  /** Field element encoding of the member address (public signal 1) */
  memberAddr: z.string().regex(/^0x[0-9a-fA-F]{1,64}$/),
  /** EVM chain id bound into the bridge proof (#649) */
  chainId: z.union([z.number().int().positive(), z.string().regex(/^[0-9]+$/)]),
  proof: z.object({
    a: z.string().regex(/^0x[0-9a-fA-F]{128}$/),
    b: z.string().regex(/^0x[0-9a-fA-F]{256}$/),
    c: z.string().regex(/^0x[0-9a-fA-F]{128}$/),
  }),
});

export type BridgeVoteRequest = z.infer<typeof bridgeVoteSchema>;

// ============================================
// SATELLITE TREASURY ESCROW SCHEMAS (ZV-107)
// ============================================

const evmAddress = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "Invalid EVM address");
const evmTxHash = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "Invalid transaction hash");
/** uint256 lock id / Soroban message nonce / wei amount, as a decimal string. */
const uint256Decimal = z.string().regex(/^[0-9]{1,78}$/, "Must be a decimal uint256");

export const escrowLockRecordSchema = z.object({
  lockId: uint256Decimal,
  daoId: z.number().int().positive(),
  proposalId: z.number().int().positive(),
  depositor: evmAddress,
  recipient: evmAddress,
  amount: uint256Decimal,
  lockTxHash: evmTxHash,
});

export const escrowResolutionSchema = z.object({
  sorobanNonce: uint256Decimal,
  resolutionTxHash: evmTxHash,
});

export const escrowRefundSchema = z.object({
  resolutionTxHash: evmTxHash,
});

// ============================================
// ONBOARDING FUNNEL SCHEMA (ZV-108)
// ============================================

export const onboardingFunnelStepSchema = z.object({
  step: z.enum([
    "registration_started",
    "explore_readonly_selected",
    "secret_created",
    "backup_viewed",
    "backup_verification_started",
    "backup_verification_passed",
    "registration_completed",
  ]),
});

// ============================================
// CIRCUIT PARAMETER SCHEMA
// ============================================

export const circuitParamsSchema = z.object({
  dao: positiveInteger,
  type: z.enum(["comment", "vote"], {
    errorMap: () => ({ message: "Type must be either 'comment' or 'vote'" }),
  }),
});

// ============================================
// AUTH TOKEN MANAGEMENT SCHEMAS
// ============================================

export const createTokenSchema = z.object({
  clientId: z.string().min(1).max(100),
  description: z.string().max(500).optional().nullable(),
  lifetimeMs: z.number().int().positive().optional().nullable(),
});

export type CreateTokenRequest = z.infer<typeof createTokenSchema>;

export const tokenIdSchema = z.object({
  tokenId: z.string().min(1),
});

export type TokenIdParams = z.infer<typeof tokenIdSchema>;

export const clientIdQuerySchema = z.object({
  clientId: z.string().min(1).optional(),
  activeOnly: z
    .union([z.string(), z.boolean()])
    .optional()
    .transform((v) => v === "true" || v === true),
});

export const auditQuerySchema = z.object({
  tokenId: z.string().min(1).optional(),
  clientId: z.string().min(1).optional(),
  action: z.string().min(1).optional(),
  limit: z
    .union([z.string(), z.number()])
    .optional()
    .transform((v) => Math.min(Number(v) || 100, 1000)),
  offset: z
    .union([z.string(), z.number()])
    .optional()
    .transform((v) => Math.max(Number(v) || 0, 0)),
});

export const didAttributeClaimSchema = z.object({
  claim: z.object({
    issuer: z.string().min(1).max(256),
    subjectDid: z.string().min(1).max(512),
    attributeKey: z.string().min(1).max(128),
    attributeValue: z.number().int().nonnegative(),
    issuedAt: z.number().int().nonnegative(),
    expiresAt: z.number().int().nonnegative(),
    signature: z.string().min(1).max(4096),
  }),
  minAttributeValue: z.number().int().nonnegative(),
});

export type DidAttributeClaimRequest = z.infer<typeof didAttributeClaimSchema>;

// ============================================
// QUADRATIC VOTING SCHEMAS
// ============================================

/**
 * Max quadratic voting constants. Must match circuits/quadratic_vote_main.circom
 * and the voting contract's MAX_QV_BUDGET.
 */
export const QV_MAX_BUDGET = 100;
export const QV_MAX_CREDITS = 10;

export const qvAllocationSchema = z.object({
  proposalId: z.number().int().nonnegative(),
  voiceCredits: z.number().int().min(0).max(QV_MAX_CREDITS),
});

export const qvCalculateSchema = z.object({
  allocations: z.array(qvAllocationSchema).min(1).max(16),
  budget: z.number().int().positive().max(QV_MAX_BUDGET).optional(),
});

export type QvCalculateRequest = z.infer<typeof qvCalculateSchema>;

export const qvTallySchema = z.object({
  ballots: z
    .array(
      z.object({ allocations: z.array(qvAllocationSchema).min(1).max(16) }),
    )
    .min(1)
    .max(1_000),
});

export type QvTallyRequest = z.infer<typeof qvTallySchema>;

export const qvParamsSchema = z.object({
  dao: z.string().regex(/^\d+$/, "dao must be a numeric string"),
});

// ============================================
// NOVA AGGREGATION SCHEMAS
// ============================================

export const novaWitnessSchema = z.object({
  secret: z.string().min(1),
  salt: z.string().min(1),
  path_elements: z.array(z.string().min(1)),
  path_indices: z.array(z.number().int().nonnegative()),
  vote_choice: z.number().int().min(0).max(1),
  nullifier: z.string().min(1),
  dao_id: z.number().int().nonnegative(),
  proposal_id: z.number().int().nonnegative(),
});

export const novaAggregateSchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .nonnegative("daoId must be a non-negative integer"),
  proposalId: z.coerce
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
  root: z
    .string()
    .regex(/^(0x)?[0-9a-fA-F]*$/, "root must be a hex string")
    .optional(),
  witnesses: z.array(novaWitnessSchema).min(1).max(1000),
});

export type NovaAggregateRequest = z.infer<typeof novaAggregateSchema>;

// ============================================
// THRESHOLD DECRYPTION SCHEMAS
// ============================================

export const ciphertextSchema = z.object({
  c1: z.string().min(1),
  c2: z.string().min(1),
});

export const thresholdInitSchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .nonnegative("daoId must be a non-negative integer"),
  proposalId: z.coerce
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
  thresholdN: z.coerce
    .number()
    .int()
    .positive("thresholdN must be a positive integer"),
  thresholdT: z.coerce
    .number()
    .int()
    .positive("thresholdT must be a positive integer"),
  creator: z.string().min(1).optional(),
});

export type ThresholdInitRequest = z.infer<typeof thresholdInitSchema>;

export const thresholdAuthorityRegisterSchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .nonnegative("daoId must be a non-negative integer"),
  proposalId: z.coerce
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
  authorityAddress: z.string().min(1),
  authorityName: z.string().min(1),
  verifierId: z.string().min(1),
});

export type ThresholdAuthorityRegisterRequest = z.infer<
  typeof thresholdAuthorityRegisterSchema
>;

export const thresholdFinalizeSchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .nonnegative("daoId must be a non-negative integer"),
  proposalId: z.coerce
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
});

export type ThresholdFinalizeRequest = z.infer<typeof thresholdFinalizeSchema>;

export const thresholdEncryptSchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .nonnegative("daoId must be a non-negative integer"),
  proposalId: z.coerce
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
  voteChoice: z.coerce.number().int().min(0).max(1),
  voterNullifier: z.string().min(1),
});

export type ThresholdEncryptRequest = z.infer<typeof thresholdEncryptSchema>;

export const thresholdTallyComputeSchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .nonnegative("daoId must be a non-negative integer"),
  proposalId: z.coerce
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
});

export type ThresholdTallyComputeRequest = z.infer<
  typeof thresholdTallyComputeSchema
>;

export const thresholdDecryptShareSchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .nonnegative("daoId must be a non-negative integer"),
  proposalId: z.coerce
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
  authorityAddress: z.string().min(1),
  privateKeyShare: z
    .string()
    .regex(
      /^-?\d+$|^0[xX][0-9a-fA-F]+$/,
      "privateKeyShare must be an integer string",
    ),
  encryptedTally: ciphertextSchema,
});

export type ThresholdDecryptShareRequest = z.infer<
  typeof thresholdDecryptShareSchema
>;

export const thresholdTallyDecryptSchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .nonnegative("daoId must be a non-negative integer"),
  proposalId: z.coerce
    .number()
    .int()
    .nonnegative("proposalId must be a non-negative integer"),
  encryptedTally: ciphertextSchema,
});

export type ThresholdTallyDecryptRequest = z.infer<
  typeof thresholdTallyDecryptSchema
>;

export const thresholdStateParamsSchema = z.object({
  daoId: positiveInteger,
  proposalId: positiveInteger,
});

// ============================================
// ADMIN SCHEMAS
// ============================================

export const adminShutdownSchema = z.object({
  reason: z.string().max(1000, "reason must be at most 1000 chars").optional(),
});

export const adminAuditLogQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1, "limit must be at least 1")
    .max(500, "limit must be at most 500")
    .default(50),
  offset: z.coerce
    .number()
    .int()
    .min(0, "offset must be non-negative")
    .default(0),
  action: z.string().min(1).optional(),
  format: z.enum(["json", "cef"]).default("json"),
  verify: z.enum(["true", "false"]).optional(),
});


export const adminDsrCreateSchema = z.object({
  nonPiiRef: z.string().trim().min(1).max(256),
  requestId: z.string().trim().min(1).max(128).optional(),
});

export const adminDsrListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

export const adminDsrIdParamSchema = z.object({
  requestId: z.string().trim().min(1).max(128),
});

export const adminDsrExecuteSchema = z.object({
  retryFailedOnly: z.boolean().optional().default(false),
});
export const adminSbtTransferAttemptsQuerySchema = z.object({
  daoId: z.coerce
    .number()
    .int()
    .positive("daoId is required and must be a positive integer"),
  limit: z.coerce
    .number()
    .int()
    .min(1, "limit must be at least 1")
    .max(500, "limit must be at most 500")
    .default(50),
  offset: z.coerce
    .number()
    .int()
    .min(0, "offset must be non-negative")
    .default(0),
});

export const adminRelayerRotateSchema = z.object({
  targetKeyId: z.string().optional(),
  targetPublicKey: z.string().optional(),
  reason: z.string().max(500).optional(),
  actor: z.string().min(1).max(100).optional(),
});

// Abuse-detection enforcement review queue (ZV-111)
export const adminAbuseHoldsQuerySchema = z.object({
  tenantId: z.string().min(1).max(64).optional(),
  status: z.enum(["held", "pending_release", "released", "escalated"]).optional(),
});

export const adminAbuseHoldReviewSchema = z.object({
  reviewerId: z.string().min(1).max(100),
  reason: z.string().min(1).max(500),
});

// Relayer key lifecycle (#746)
const operatorId = z.string().min(1).max(100);
// `${cosignerId}.${expiresAtMs}.${hmacHex}` — see issueActionApproval.
const cosignerApproval = z.string().regex(/^[\w-]{1,64}\.\d{10,16}\.[0-9a-f]{64}$/);

export const adminRelayerRotationActionSchema = z.object({
  actor: operatorId.optional(),
  reason: z.string().max(500).optional(),
});

export const adminRelayerCompromiseSchema = z.object({
  key: z.string().min(1).max(100),
  declaredBy: operatorId,
  reason: z.string().min(1).max(500),
  confirmation: cosignerApproval.optional(),
});

export const adminRelayerSweepSchema = z.object({
  key: z.string().min(1).max(100),
  requestedBy: operatorId,
  confirmation: cosignerApproval,
});

export const adminRelayerHaltSchema = z.object({
  reason: z.string().min(1).max(500),
  actor: operatorId.optional(),
});

export const adminRelayerRegisterKeySchema = z.object({
  id: z.string().optional(),
  secretKey: z.string().optional(),
  publicKey: z.string().optional(),
  signerType: z
    .enum(["local", "aws_kms", "gcp_kms", "pkcs11", "test"])
    .default("local"),
  kmsKeyId: z.string().optional(),
  kmsRegion: z.string().optional(),
  role: z.enum(["primary", "secondary", "standby"]).default("secondary"),
  makeActive: z.boolean().default(false),
});

export const adminRelayerGenerateKeySchema = z.object({
  role: z.enum(["primary", "secondary", "standby"]).default("secondary"),
  makeActive: z.boolean().default(false),
});

export const adminRelayerFundKeySchema = z.object({
  publicKey: z.string().min(50, "publicKey must be a valid Stellar address"),
  friendbotUrl: z.string().url().optional(),
});

// ============================================
// REMEDIATION SCHEMAS
// ============================================

export const remediationHistoryQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1, "limit must be at least 1")
    .max(1000, "limit must be at most 1000")
    .default(50),
});

// ============================================
// PAYMENTS / SWAP SCHEMAS (#594 #597)
// Single source of truth for pay + swap routes AND openapi.ts ENDPOINTS.
// Addresses are Stellar StrKey-encoded: G... (ed25519 public key) or M...
// (muxed account, G... base + 64-bit ID). M... and G... are NOT
// interchangeable — sending a muxed-bound payment to the bare G... base
// credits the shared base balance instead of the virtual sub-account.
// ============================================

const STELLAR_G_RE = /^G[A-Z2-7]{55}$/;
const STELLAR_M_RE = /^M[A-Z2-7]{68}$/;

export const stellarGAddressSchema = z
  .string()
  .regex(STELLAR_G_RE, "must be a valid Stellar G... address")
  .openapi({ example: "GABCDEF234567...", description: "Stellar ed25519 public key (G...)" });

export const stellarMuxedAddressSchema = z
  .string()
  .regex(STELLAR_M_RE, "must be a valid Stellar M... muxed address")
  .openapi({ example: "MAAAAAAAAA...", description: "Stellar muxed account (M...)" });

export const stellarDestinationSchema = z
  .string()
  .refine((v) => STELLAR_G_RE.test(v) || STELLAR_M_RE.test(v), {
    message: "destination must be a valid Stellar G... or M... address",
  })
  .openapi({
    example: "GABCDEF234567...",
    description:
      "Payment destination. G... = base account, M... = muxed sub-account. They are not interchangeable.",
  });

export const paymentAssetSchema = z
  .enum(["XLM", "USDC", "EURC"])
  .openapi({ example: "XLM", description: "Payment asset code" });

export const paymentAmountSchema = z
  .string()
  .regex(/^\d+(\.\d{1,7})?$/, "amount must be a decimal string with up to 7 decimals")
  .refine((v) => Number(v) > 0, { message: "amount must be > 0" })
  .openapi({ example: "10.0000000", description: "Amount as decimal string, max 7 decimals" });

/**
 * Memos are public and permanent on the ledger. `memo` is a UTF-8 text memo
 * (max 28 bytes, denylist applied); `memoHash` is a 32-byte hash reference that
 * publishes only a commitment. Use at most one. `memoPolicyOverride` waives the
 * denylist for this op only and is written to the audit log.
 */
export const memoPolicyOverrideSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(MEMO_OVERRIDE_MIN_REASON_LENGTH, "memoPolicyOverride.reason must be at least 10 characters")
      .max(200),
  })
  .openapi("MemoPolicyOverride");

export const paymentOpSchema = z
  .object({
    destination: stellarDestinationSchema,
    asset: paymentAssetSchema,
    amount: paymentAmountSchema,
    memo: z.string().optional().openapi({ example: "invoice-42", description: "Public text memo, max 28 bytes" }),
    memoHash: z.string().optional().openapi({ description: "Hash memo: 64 hex chars (32 bytes)" }),
    memoPolicyOverride: memoPolicyOverrideSchema.optional(),
  })
  .superRefine((op, ctx) => {
    if (op.memo !== undefined && op.memoHash !== undefined) {
      ctx.addIssue({ code: "custom", path: ["memoHash"], message: "Use either memo or memoHash, not both" });
      return;
    }
    const check =
      op.memo !== undefined
        ? validateTextMemo(op.memo, op.memoPolicyOverride !== undefined)
        : op.memoHash !== undefined
          ? validateHashMemo(op.memoHash)
          : null;
    if (check && !check.ok) {
      ctx.addIssue({ code: "custom", path: [op.memo !== undefined ? "memo" : "memoHash"], message: check.message });
    }
  })
  .openapi("PaymentOp");

export const payRequestSchema = paymentOpSchema.openapi("PayRequest");

/** Stellar allows one memo per transaction, so every op in a batch must share it. */
export const payBatchRequestSchema = z
  .object({
    ops: z
      .array(paymentOpSchema)
      .min(1)
      .max(100)
      .superRefine((ops, ctx) => {
        ops.forEach((op, i) => {
          if (i > 0 && !sameMemo(op, ops[0]!)) {
            ctx.addIssue({
              code: "custom",
              path: [i],
              message: "All ops in a batch must carry the same memo (one memo per Stellar transaction)",
            });
          }
        });
      })
      .openapi({ description: "Batch operations (max 100/tx)" }),
  })
  .openapi("PayBatchRequest");

export const swapQuoteQuerySchema = z.object({
  from: paymentAssetSchema,
  to: paymentAssetSchema,
  amount: paymentAmountSchema,
});

export const swapSubmitRequestSchema = z
  .object({
    from: paymentAssetSchema,
    to: paymentAssetSchema,
    amount: paymentAmountSchema,
    destMin: paymentAmountSchema.optional().openapi({ example: "9.5000000" }),
    destination: stellarDestinationSchema.optional().openapi({
      description: "Defaults to the relayer account when omitted",
    }),
  })
  .openapi("SwapSubmitRequest");

// ============================================
// SAFE DOMAIN FORMS — SPIKE-132 / #923
//
// Shared validators for every boundary that accepts Stellar addresses,
// amounts, contract IDs, asset codes and memos.  These are the canonical
// source of truth for field-level error messages; frontend validators mirror
// them via the shared `stellarAmount` / `stellar-address` helpers.
//
// Rules:
//  • Amounts: reject scientific notation, Unicode digits, leading zeros,
//    sub-stroop precision, zero/negative values, and i64 overflow (> MAX_STROOPS).
//  • Addresses: reject wrong-network addresses (G.../M... for mainnet;
//    Unicode confusables handled by detectConfusableMixedScript).
//  • Contract IDs: C... Soroban contract addresses.
//  • Asset codes: 1-12 alphanumeric chars (Stellar alphanum4 / alphanum12).
//  • Memos: text memos ≤ 28 bytes; hash memos as 64 hex chars.
//  • All string fields: trimmed before validation; empty strings rejected.
// ============================================

const MAX_STELLAR_STROOPS_STR = "922337203685.4775807"; // i64::MAX / 1e7

/** Rejects scientific notation, Unicode digits, overflow, zero, and sub-stroop precision. */
export const safeAmountSchema = z
  .string()
  .trim()
  .min(1, "Amount is required")
  .refine((v) => !/[eE]/.test(v), { message: "Scientific notation is not allowed" })
  .refine((v) => /^[0-9]+(\.[0-9]+)?$/.test(v), {
    message: "Amount must be a plain decimal number (e.g. 10.5000000)",
  })
  .refine(
    (v) => {
      const parts = v.split(".");
      return !parts[1] || parts[1].length <= 7;
    },
    { message: "Amount must have at most 7 decimal places (stroop precision)" },
  )
  .refine((v) => parseFloat(v) > 0, { message: "Amount must be greater than zero" })
  .refine(
    (v) => {
      // Guard against i64 overflow using string comparison on the integer part.
      const whole = v.split(".")[0];
      const max = MAX_STELLAR_STROOPS_STR.split(".")[0];
      if (whole.length > max.length) return false;
      if (whole.length === max.length) return whole <= max;
      return true;
    },
    { message: "Amount exceeds the Stellar i64 maximum" },
  )
  .openapi({ example: "10.0000000", description: "Stellar amount (max 7 decimal places)" });

/** Accepts G... (base) and M... (muxed) Stellar addresses. */
export const safeAddressSchema = z
  .string()
  .trim()
  .min(1, "Address is required")
  .refine(
    (v) => /^G[A-Z2-7]{55}$/.test(v) || /^M[A-Z2-7]{68}$/.test(v),
    {
      message:
        "Invalid Stellar address. Must be a G... account (56 chars) or M... muxed account (69 chars) using base32 characters only",
    },
  )
  .refine(
    (v) => !detectConfusableMixedScript(v),
    { message: "Address contains confusable or mixed-script characters" },
  )
  .openapi({
    example: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN",
    description: "Stellar G... or M... address",
  });

/** Accepts Soroban C... contract IDs. */
export const safeContractIdSchema = z
  .string()
  .trim()
  .min(1, "Contract ID is required")
  .regex(/^C[A-Z2-7]{55}$/, "Invalid Soroban contract ID (must be C... 56 chars, base32)")
  .openapi({ example: "CCJZ5DGALEBFA4L3H5L67YXYGEJ5KLQ4AIOC7FEPH7CFAWTTF6NGA3Z", description: "Soroban contract ID" });

/** Stellar asset code: 1-4 chars (alphanum4) or 5-12 chars (alphanum12). */
export const safeAssetCodeSchema = z
  .string()
  .trim()
  .min(1, "Asset code is required")
  .max(12, "Asset code must be 12 characters or fewer")
  .regex(/^[A-Za-z0-9]+$/, "Asset code must be alphanumeric (A-Z, 0-9)")
  .openapi({ example: "USDC", description: "Stellar asset code (alphanum4 or alphanum12)" });

/** Stellar text memo: UTF-8, max 28 bytes. */
export const safeMemoTextSchema = z
  .string()
  .refine((m) => validateTextMemo(m, true).ok, "Memo text must be 28 bytes or fewer")
  .openapi({ example: "invoice-42", description: "Stellar text memo (max 28 bytes)" });

/** Stellar hash memo: 64 hex characters. */
export const safeMemoHashSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/, "Memo hash must be 64 hex characters")
  .openapi({ description: "Stellar hash memo (64 hex chars)" });

/**
 * Combined safe payment form schema used by SwapPanel, DepositWithdraw,
 * DaoMultisigManagement and VoterRegistration.
 *
 * Validates all fields at the boundary before any transaction is constructed.
 */
export const safePaymentFormSchema = z.object({
  destination: safeAddressSchema,
  amount: safeAmountSchema,
  asset: safeAssetCodeSchema,
  memo: safeMemoTextSchema.optional(),
});

export type SafePaymentForm = z.infer<typeof safePaymentFormSchema>;
