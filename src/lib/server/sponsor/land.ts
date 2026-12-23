import { setTimeout as pause } from "node:timers/promises";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  rpc,
  TimeoutInfinite,
  TransactionBuilder,
  type Keypair,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk";
import { fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { ledger } from "@/lib/shared/stellar/ledger";
import { STELLAR } from "@/lib/shared/stellar/network";

const INCLUSION_FEE_STROOPS = "1000";
const LEDGERS_TO_LAND = 3;
const CHECK_PAUSE_MS = 1_000;
const MOST_CHECKS = 60;

export type LandingFailure = "refused" | "not-landed" | "network";

type SignableTransaction = { payer: Keypair; transaction: Transaction; lastLedger: number };

export const draftFrom = async (payer: Keypair, operations: xdr.Operation[]) => {
  const address = payer.publicKey();
  const account = await ledger.getAccount(address).catch(() => ledger.requestAirdrop(address));
  const lastLedger = (await ledger.getLatestLedger()).sequence + LEDGERS_TO_LAND;

  const builder = new TransactionBuilder(account, {
    fee: INCLUSION_FEE_STROOPS,
    networkPassphrase: STELLAR.passphrase,
  });
  operations.forEach((operation) => builder.addOperation(operation));
  const draft = builder
    .setTimeout(TimeoutInfinite)
    .setLedgerbounds(0, lastLedger + 1)
    .build();
  return { draft, lastLedger };
};

/**
 * The network can accept two transactions from one account at the same moment and then drop one without an answer.
 * After its last ledger a transaction can never run, so a "not-landed" call is safe to send again.
 */
export const signAndLand = async ({
  payer,
  transaction,
  lastLedger,
}: SignableTransaction): Promise<Outcome<string, LandingFailure>> => {
  transaction.sign(payer);
  const hash = bytesToHex(transaction.hash());
  const sent = await ledger.sendTransaction(transaction).catch(() => null);
  if (sent && sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
    return fail("not-landed", sent.errorResult?.result.type ?? sent.status);
  }

  for (let check = 0; check < MOST_CHECKS; check += 1) {
    await pause(CHECK_PAUSE_MS);
    const answer = await ledger.getTransaction(hash).catch(() => null);
    if (!answer) continue;
    if (answer.status === rpc.Api.GetTransactionStatus.SUCCESS) return succeed(hash);
    if (answer.status === rpc.Api.GetTransactionStatus.FAILED) return fail("refused", `Transaction ${hash} failed`);
    if (answer.latestLedger >= lastLedger) return fail("not-landed", `The ledger dropped transaction ${hash}`);
  }
  return fail("network", `The network did not say what happened to transaction ${hash}`);
};
