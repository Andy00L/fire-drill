import { Asset, Contract, nativeToScVal, Operation, type Keypair } from "@stellar/stellar-sdk";
import { draftFrom, signAndLand, type LandingFailure } from "@/lib/server/sponsor/land";
import { deriveTeller } from "@/lib/server/sponsor/payers";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { readDollarCents } from "@/lib/shared/stellar/dollars";
import { addressToScVal, ledger } from "@/lib/shared/stellar/ledger";
import { centsToUnits, TEST_DOLLAR, TEST_DOLLAR_CONTRACT_ID } from "@/lib/shared/stellar/network";

const GIFT_CENTS = 50_00;
const STOCK_CENTS = 400_00;
const MOST_XLM_PER_PURCHASE = "9000";
const MAX_ATTEMPTS = 3;

type TellerFailure = LandingFailure | "no-dollars-for-sale";
export type Gift = { hash: string | null; boxCents: number };

const buyStock = async (teller: Keypair): Promise<Outcome<string, TellerFailure>> => {
  const { draft, lastLedger } = await draftFrom(teller, [
    Operation.changeTrust({ asset: TEST_DOLLAR }),
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(),
      sendMax: MOST_XLM_PER_PURCHASE,
      destination: teller.publicKey(),
      destAsset: TEST_DOLLAR,
      destAmount: (STOCK_CENTS / 100).toFixed(2),
    }),
  ]);
  const bought = await signAndLand({ payer: teller, transaction: draft, lastLedger });
  return !bought.ok && bought.reason === "refused" ? fail("no-dollars-for-sale", bought.detail) : bought;
};

const sendDollars = async (teller: Keypair, boxId: string, cents: number): Promise<Outcome<string, TellerFailure>> => {
  const transfer = new Contract(TEST_DOLLAR_CONTRACT_ID).call(
    "transfer",
    addressToScVal(teller.publicKey()),
    addressToScVal(boxId),
    nativeToScVal(centsToUnits(cents), { type: "i128" }),
  );
  const { draft, lastLedger } = await draftFrom(teller, [transfer]);
  return signAndLand({ payer: teller, transaction: await ledger.prepareTransaction(draft), lastLedger });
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
  let outcome: Outcome<Gift, TellerFailure> = fail("not-landed", "The teller did not answer");
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    outcome = await giveOnce(boxId).catch((error: unknown) => fail("network", describeError(error)));
    if (outcome.ok || outcome.reason === "no-dollars-for-sale") return outcome;
  }
  return outcome;
};
