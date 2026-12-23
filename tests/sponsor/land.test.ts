import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { Account, Keypair, Operation, rpc, TimeoutInfinite, TransactionBuilder } from "@stellar/stellar-sdk";
import { signAndLand } from "@/lib/server/sponsor/land";
import { ledger } from "@/lib/shared/stellar/ledger";
import { STELLAR } from "@/lib/shared/stellar/network";

const LAST_LEDGER = 103;
const payer = Keypair.random();

const sendTransaction = spyOn(ledger, "sendTransaction");
const getTransaction = spyOn(ledger, "getTransaction");

const land = () => {
  const transaction = new TransactionBuilder(new Account(payer.publicKey(), "0"), {
    fee: "100",
    networkPassphrase: STELLAR.passphrase,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: "2" }))
    .setTimeout(TimeoutInfinite)
    .build();
  return signAndLand({ payer, transaction, lastLedger: LAST_LEDGER });
};

const answerSending = (status: rpc.Api.SendTransactionStatus) =>
  sendTransaction.mockResolvedValue({ status, hash: "", latestLedger: 100, latestLedgerCloseTime: 0 });

const missingAt = (latestLedger: number): rpc.Api.GetMissingTransactionResponse => ({
  status: rpc.Api.GetTransactionStatus.NOT_FOUND,
  txHash: "",
  latestLedger,
  latestLedgerCloseTime: 0,
  oldestLedger: 0,
  oldestLedgerCloseTime: 0,
});

beforeEach(() => {
  sendTransaction.mockReset();
  getTransaction.mockReset();
});
afterAll(() => {
  mock.restore();
});

describe("a transaction", () => {
  test("that the network accepted counts as lost only after its last ledger", async () => {
    answerSending("PENDING");
    getTransaction.mockResolvedValueOnce(missingAt(102)).mockResolvedValueOnce(missingAt(103));
    expect(await land()).toMatchObject({ ok: false, reason: "not-landed" });
    expect(getTransaction).toHaveBeenCalledTimes(2);
  });

  test("is still followed when the connection breaks while sending and while waiting", async () => {
    sendTransaction.mockRejectedValue(new Error("connection reset"));
    getTransaction.mockRejectedValueOnce(new Error("connection reset")).mockResolvedValueOnce(missingAt(103));
    expect(await land()).toMatchObject({ ok: false, reason: "not-landed" });
    expect(getTransaction).toHaveBeenCalledTimes(2);
  });

  test("that the network turned away can be sent again at once", async () => {
    answerSending("TRY_AGAIN_LATER");
    expect(await land()).toMatchObject({ ok: false, reason: "not-landed", detail: "TRY_AGAIN_LATER" });
    expect(getTransaction).not.toHaveBeenCalled();
  });
});
