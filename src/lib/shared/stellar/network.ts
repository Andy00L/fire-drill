import { Asset, Networks } from "@stellar/stellar-sdk";
import deployments from "../../../../contracts/deployments.json";

export const STELLAR = {
  passphrase: Networks.TESTNET,
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  explorerUrl: "https://stellar.expert/explorer/testnet",
} as const;

export const SEAL_CONTRACT_ID = deployments.testnet.fireSeal;

/** Published in https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-stellar-accounts-0.8-2026-10-25.md */
export const SMART_ACCOUNT = {
  wasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  digestScheme: "preimage-v1",
  passkeyVerifierId: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  thresholdPolicyId: "CAZ2WFUDXGX265LOEARFEOYYUL6F4BYWXZLGUAWZNJY3MRFPNLSZVS4S",
  spendingLimitPolicyId: "CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5",
} as const;

/** Circle's test dollar: https://developers.circle.com/stablecoins/usdc-contract-addresses */
export const TEST_DOLLAR = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
export const TEST_DOLLAR_CONTRACT_ID = TEST_DOLLAR.contractId(STELLAR.passphrase);

const UNITS_PER_CENT = 100_000n;

export const centsToUnits = (cents: number) => BigInt(cents) * UNITS_PER_CENT;
export const unitsToCents = (units: bigint) => Number(units / UNITS_PER_CENT);

export const linkToTransaction = (hash: string) => `${STELLAR.explorerUrl}/tx/${hash}`;
export const linkToContract = (contractId: string) => `${STELLAR.explorerUrl}/contract/${contractId}`;
