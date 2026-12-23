import { Keypair } from "@stellar/stellar-sdk";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

/** A ledger takes one transaction per account, so several payers taking turns let several people act at once. */
const PAYER_COUNT = 6;

let nextPayer = Math.floor(Math.random() * PAYER_COUNT);

const throwawaySecret = randomBytes(32);

const readSecret = () => {
  const secret = process.env.SPONSOR_SECRET;
  return secret ? utf8ToBytes(secret) : throwawaySecret;
};

const deriveAccount = (role: string) => Keypair.fromRawEd25519Seed(hmac(sha256, readSecret(), utf8ToBytes(role)));

export const deriveTeller = () => deriveAccount("teller");

export const drawPayers = () => {
  const firstPayer = nextPayer;
  nextPayer = (nextPayer + 1) % PAYER_COUNT;
  return [...Array(PAYER_COUNT).keys()].map((offset) => deriveAccount(`payer-${(firstPayer + offset) % PAYER_COUNT}`));
};
