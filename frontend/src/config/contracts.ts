// Deployed contract addresses and network configuration
// Auto-generated on Fri  3 Apr 2026 00:43:03 BST
//
// Issue #556 — single config source: rpcUrl is now sourced from env.ts so
// that VITE_SOROBAN_RPC_URL can override it at build time without touching
// this file.  Import SOROBAN_RPC_URL from "./env" if you need the raw string.

import { SOROBAN_RPC_URL } from "./env";

export const CONTRACTS = {
  REGISTRY_ID: "CBGK5YFR5544QNHUNR4WKB5ECL75DAY3R4M5UNALA42ZBPKOFNL5RM43",
  SBT_ID: "CCHLRCF47DJFQY6AR2PE3WRDRT7SDKSQJSJUGU77COW7GZMY5YTEUWYX",
  TREE_ID: "CAZC3WSRGE3PI6AZ3NHRKIZFVBEOOLFDP7RD6BMHIMRYV4VEYC42ARQZ",
  VOTING_ID: "CCYGWEUNWOBHJ6JIHDMTK2XSSDVMQ7ZGBJQE6QR2VYD4FRQGZR5EYKJ2",
  COMMENTS_ID: "CCUZNVADC24GEOPRD5A6PBCZGOQ6QOKJU6E5UBXI6RKDC7AWN5ATXNFF",
  // Treasury holds USDC/EURC for high-volume payouts (real, no mocks)
  // Empty when unset — placeholder C… strings are rejected by guardrails (#646)
  TREASURY_ID: (import.meta.env.VITE_TREASURY_CONTRACT_ID as string) || "",
  // Thin rewards crate (Vote-to-Earn)
  REWARDS_ID: (import.meta.env.VITE_REWARDS_CONTRACT_ID as string) || "",
} as const;

export const ASSET_ISSUERS = {
  USDC: (import.meta.env.VITE_USDC_ISSUER as string) || "GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
  EURC: (import.meta.env.VITE_EURC_ISSUER as string) || "GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
} as const;

export const NETWORK_CONFIG = {
  // Sourced from VITE_SOROBAN_RPC_URL env var (issue #556 — no more hardcode).
  rpcUrl: SOROBAN_RPC_URL,
  networkPassphrase: "Test SDF Network ; September 2015",
  networkName: "testnet",
} as const;

// Deployment version - changes on each deployment
// Used for cache invalidation in frontend. Injected at build time; falls back
// to a build-stamp constant when not provided.
export const DEPLOY_VERSION =
  (import.meta.env.VITE_DEPLOY_VERSION as string | undefined) ||
  (import.meta.env.VITE_APP_VERSION as string | undefined) ||
  "dev";

// Contract method names for type safety
export const CONTRACT_METHODS = {
  REGISTRY: {
    CREATE_DAO: "create_dao",
    GET_DAO: "get_dao",
    CREATE_AND_INIT_DAO: "create_and_init_dao",
    CREATE_AND_INIT_DAO_NO_REG: "create_and_init_dao_no_reg",
  },
  SBT: {
    MINT: "mint",
    MINT_FROM_REGISTRY: "mint_from_registry",
    HAS: "has",
  },
  TREE: {
    INIT_TREE: "init_tree",
    REGISTER_WITH_CALLER: "register_with_caller",
    GET_ROOT: "get_root",
  },
  VOTING: {
    SET_VK: "set_vk",
    CREATE_PROPOSAL: "create_proposal",
    VOTE: "vote",
    GET_PROPOSAL: "get_proposal",
    GET_RESULTS: "get_results",
  },
} as const;
