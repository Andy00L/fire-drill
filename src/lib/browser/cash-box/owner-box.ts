import { base64URLStringToBuffer, bufferToBase64URLString } from "@simplewebauthn/browser";
import {
  createCallContractContext,
  createSpendingLimitParams,
  createThresholdParams,
  createWebAuthnSigner,
  LEDGERS_PER_DAY,
  SmartAccountKit,
  type StorageAdapter,
} from "smart-account-kit";
import { z } from "zod";
import type { PasskeyPrompt } from "@/lib/browser/cash-box/passkey-tap";
import { describeError, fail, succeed, type Outcome } from "@/lib/shared/outcome";
import { waitForConfirmation, type Confirmation } from "@/lib/shared/stellar/ledger";
import { centsToUnits, SMART_ACCOUNT, STELLAR, TEST_DOLLAR_CONTRACT_ID } from "@/lib/shared/stellar/network";

const APP_NAME = "Fire Drill";
const FRIENDS_NEEDED = 2;

type BoxKitOptions = {
  sponsorUrl: string;
  passkeys: PasskeyPrompt;
  rpId: string;
  origin: string;
  storage: StorageAdapter;
};

export type Box = { boxId: string; credentialId: string; publicKey: string };
export type Friend = Box & { name: string };

export const createBoxKit = ({ sponsorUrl, passkeys, rpId, origin, storage }: BoxKitOptions) =>
  new SmartAccountKit({
    rpcUrl: STELLAR.rpcUrl,
    networkPassphrase: STELLAR.passphrase,
    accountWasmHash: SMART_ACCOUNT.wasmHash,
    webauthnVerifierAddress: SMART_ACCOUNT.passkeyVerifierId,
    relayerUrl: sponsorUrl,
    rpId,
    rpName: APP_NAME,
    allowedOrigins: [origin],
    webAuthn: passkeys,
    storage,
  });

/** One fingerprint creates the passkey and the box it opens. */
export const openNewBox = async (
  kit: SmartAccountKit,
  ownerName: string,
): Promise<Outcome<Box & { hash: string }, "not-opened">> => {
  try {
    const { contractId, credentialId, publicKey, submitResult } = await kit.createWallet(APP_NAME, ownerName, {
      autoSubmit: true,
    });
    if (!submitResult?.success) {
      return fail("not-opened", submitResult ? submitResult.error.message : "The box was not sent to the network");
    }
    return succeed({
      boxId: contractId,
      credentialId,
      publicKey: bufferToBase64URLString(new Uint8Array(publicKey).buffer),
      hash: submitResult.hash,
    });
  } catch (error) {
    return fail("not-opened", describeError(error));
  }
};

type BoxChange = Parameters<SmartAccountKit["signAndSubmitAdmin"]>[0];

const changeBox = async (
  kit: SmartAccountKit,
  prepareChange: () => Promise<BoxChange>,
): Promise<Outcome<Confirmation, "not-changed">> => {
  try {
    const sent = await kit.signAndSubmitAdmin(await prepareChange());
    if (!sent.success) return fail("not-changed", sent.error.message);
    const confirmed = await waitForConfirmation(sent.hash);
    return confirmed.ok ? confirmed : fail("not-changed", confirmed.detail);
  } catch (error) {
    return fail("not-changed", describeError(error));
  }
};

const newRuleSchema = z.object({ id: z.number() });

/** Lets any two of these friends together pay out of the box, up to a daily limit that the ledger enforces. */
export const giveKeyToFriends = async (
  kit: SmartAccountKit,
  friends: Friend[],
  dailyLimitCents: number,
): Promise<Outcome<{ ruleId: number; hash: string }, "too-few-friends" | "not-changed">> => {
  if (friends.length < FRIENDS_NEEDED) return fail("too-few-friends", `${friends.length} of ${FRIENDS_NEEDED} friends`);

  const signers = friends.map(({ publicKey, credentialId }) =>
    createWebAuthnSigner(
      SMART_ACCOUNT.passkeyVerifierId,
      new Uint8Array(base64URLStringToBuffer(publicKey)),
      credentialId,
    ),
  );
  const dailyLimit = createSpendingLimitParams(centsToUnits(dailyLimitCents), LEDGERS_PER_DAY);
  const changed = await changeBox(kit, () =>
    kit.rules.add(
      createCallContractContext(TEST_DOLLAR_CONTRACT_ID),
      "two friends",
      signers,
      new Map([
        [SMART_ACCOUNT.thresholdPolicyId, kit.convertPolicyParams("threshold", createThresholdParams(FRIENDS_NEEDED))],
        [SMART_ACCOUNT.spendingLimitPolicyId, kit.convertPolicyParams("spending_limit", dailyLimit)],
      ]),
    ),
  );
  if (!changed.ok) return changed;

  const rule = newRuleSchema.safeParse(changed.value.returnValue);
  return rule.success
    ? succeed({ ruleId: rule.data.id, hash: changed.value.hash })
    : fail("not-changed", rule.error.message);
};

export const takeKeyBack = (kit: SmartAccountKit, ruleId: number) => changeBox(kit, () => kit.rules.remove(ruleId));

/** The owner's own fingerprint pays any amount. The daily limit holds for friends only. */
export const payFromBox = async (
  kit: SmartAccountKit,
  recipient: string,
  cents: number,
): Promise<Outcome<string, "not-paid">> => {
  const paid = await kit.transfer(TEST_DOLLAR_CONTRACT_ID, recipient, cents / 100);
  return paid.success ? succeed(paid.hash) : fail("not-paid", paid.error.message);
};
