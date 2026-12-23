import { describe, expect, test } from "bun:test";
import { Address, Asset, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { readOpening } from "@/lib/browser/cash-box/friend-opening";
import { addressToScVal } from "@/lib/shared/stellar/ledger";
import { centsToUnits, STELLAR, TEST_DOLLAR_CONTRACT_ID } from "@/lib/shared/stellar/network";

const inventContractId = () => new Asset("BOX", Keypair.random().publicKey()).contractId(STELLAR.passphrase);
const SAMS_BOX = inventContractId();
const MAYAS_BOX = inventContractId();
const OTHER_CONTRACT = inventContractId();

type Request = { contractId?: string; functionName?: string; signedFor?: string; hidesSecondCall?: boolean };

const invoke = (contractId: string, functionName: string, hiddenCalls: xdr.SorobanAuthorizedInvocation[] = []) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(contractId).toScAddress(),
        functionName,
        args: [
          addressToScVal(SAMS_BOX),
          addressToScVal(MAYAS_BOX),
          nativeToScVal(centsToUnits(20_00), { type: "i128" }),
        ],
      }),
    ),
    subInvocations: hiddenCalls,
  });

const askFriend = ({
  contractId = TEST_DOLLAR_CONTRACT_ID,
  functionName = "transfer",
  signedFor = SAMS_BOX,
  hidesSecondCall = false,
}: Request = {}) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(signedFor).toScAddress(),
        nonce: 7n,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: invoke(contractId, functionName, hidesSecondCall ? [invoke(OTHER_CONTRACT, "transfer")] : []),
  }).toXdr("base64");

describe("a friend who is asked for a fingerprint", () => {
  test("sees the box, the receiver and the amount that the signature covers", () => {
    expect(readOpening(askFriend())).toMatchObject({
      ok: true,
      value: { boxId: SAMS_BOX, recipient: MAYAS_BOX, cents: 20_00, signedBy: [] },
    });
  });

  test.each([
    ["lets somebody spend later", askFriend({ functionName: "approve" })],
    ["moves something other than dollars", askFriend({ contractId: OTHER_CONTRACT })],
    ["hides a second call", askFriend({ hidesSecondCall: true })],
    ["pays from a different box than it is signed for", askFriend({ signedFor: MAYAS_BOX })],
    ["is not a request at all", "bm90IGEgcmVxdWVzdA=="],
  ])("is not asked to sign a request that %s", (_trick, authorization) => {
    expect(readOpening(authorization)).toMatchObject({ ok: false, reason: "not-a-payment" });
  });
});
