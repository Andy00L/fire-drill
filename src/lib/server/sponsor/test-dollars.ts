import {
  Asset,
  Contract,
  nativeToScVal,
  Operation,
  TransactionBuilder,
  type Keypair,
  type Transaction,
  type xdr,
} from "@stellar/stellar-sdk";
import { deriveTeller } from "@/lib/server/sponsor/payers";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { readDollarCents } from "@/lib/shared/stellar/dollars";
import { addressToScVal, ledger, waitForConfirmation } from "@/lib/shared/stellar/ledger";
import { centsToUnits, STELLAR, TEST_DOLLAR, TEST_DOLLAR_CONTRACT_ID } from "@/lib/shared/stellar/network";

const GIFT_CENTS = 50_00;
const STOCK_CENTS = 400_00;
const MOST_XLM_PER_PURCHASE = "9000";
const LONGEST_WAIT_SECONDS = 60;
const MAX_ATTEMPTS = 3;

type TellerFailure = "no-dollars-for-sale" | "busy" | "network";
export type Gift = { hash: string | null; boxCents: number };

const draftFromTeller = async (teller: Keypair, operations: xdr.Operation[]) => {
  const address = teller.publicKey();
  const account = await ledger.getAccount(address).catch(() => ledger.requestAirdrop(address));
  const builder = new TransactionBuilder(account, { fee: "1000", networkPassphrase: STELLAR.passphrase });
  operations.forEach((operation) => builder.addOperation(operation));
  return builder.setTimeout(LONGEST_WAIT_SECONDS).build();
};

const signAndConfirm = async (teller: Keypair, transaction: Transaction) => {
  transaction.sign(teller);
  const response = await ledger.sendTransaction(transaction);
  return response.status === "PENDING" || response.status === "DUPLICATE"
    ? waitForConfirmation(response.hash)
    : fail("refused", response.errorResult?.toXdr("base64") ?? response.status);
};

const buyStock = async (teller: Keypair): Promise<Outcome<string, TellerFailure>> => {
  const purchase = await draftFromTeller(teller, [
    Operation.changeTrust({ asset: TEST_DOLLAR }),
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: MOST_XLM_PER_PURCHASE,
      destination: teller.publicKey(),
      destAsset: TEST_DOLLAR,
      destAmount: (STOCK_CENTS / 100).toFixed(2),
    }),
  ]);
  const bought = await signAndConfirm(teller, purchase);
  return bought.ok ? succeed(bought.value.hash) : fail("no-dollars-for-sale", bought.detail);
};

const sendDollars = async (teller: Keypair, boxId: string, cents: number): Promise<Outcome<string, TellerFailure>> => {
  const transfer = new Contract(TEST_DOLLAR_CONTRACT_ID).call(
    "transfer",
    addressToScVal(teller.publicKey()),
    addressToScVal(boxId),
    nativeToScVal(centsToUnits(cents), { type: "i128" }),
  );
  const sent = await signAndConfirm(teller, await ledger.prepareTransaction(await draftFromTeller(teller, [transfer])));
  return sent.ok ? succeed(sent.value.hash) : fail("busy", sent.detail);
};

const giveOnce = async (boxId: string): Promise<Outcome<Gift, TellerFailure>> => {
  const box = await readDollarCents(boxId);
  if (!box.ok) return fail("network", box.detail);

  const missingCents = GIFT_CENTS - box.value;
  if (missingCents <= 0) return succeed({ hash: null, boxCents: box.value });

  const teller = deriveTeller();
  const stock = await readDollarCents(teller.publicKey());
  if (!stock.ok || stock.value < missingCents) {
    const purchase = await buyStock(teller);
    if (!purchase.ok) return purchase;
  }

  const sent = await sendDollars(teller, boxId, missingCents);
  return sent.ok ? succeed({ hash: sent.value, boxCents: GIFT_CENTS }) : sent;
};

/** Tops a box up to $50 in test dollars, bought with free test lumens on the test network's own market. */
export const giveTestDollars = async (boxId: string): Promise<Outcome<Gift, TellerFailure>> => {
  let outcome: Outcome<Gift, TellerFailure> = fail("busy", "The teller did not answer");
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    outcome = await giveOnce(boxId).catch((error: unknown) => fail("network", describeError(error)));
    if (outcome.ok || outcome.reason === "no-dollars-for-sale") return outcome;
  }
  return outcome;
};
