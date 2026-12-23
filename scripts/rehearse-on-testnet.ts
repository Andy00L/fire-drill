import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { Asset, Contract, Keypair, nativeToScVal, type xdr } from "@stellar/stellar-sdk";
import { MemoryStorage } from "smart-account-kit";
import { POST as sponsorCall } from "@/app/api/sponsor/route";
import { POST as giveTestDollars } from "@/app/api/test-dollars/route";
import { draftOpening, payOpening, readOpening, signOpening } from "@/lib/browser/cash-box/friend-opening";
import { readFriendsOfBox } from "@/lib/browser/cash-box/friends-rule";
import {
  createBoxKit,
  giveKeyToFriends,
  openNewBox,
  payFromBox,
  takeKeyBack,
  type Friend,
} from "@/lib/browser/cash-box/owner-box";
import type { PasskeyPrompt } from "@/lib/browser/cash-box/passkey-tap";
import { sealFingerprint } from "@/lib/browser/seal/seal-on-ledger";
import { drawPayers } from "@/lib/server/sponsor/payers";
import { sendAndPay } from "@/lib/server/sponsor/send";
import type { Outcome } from "@/lib/shared/outcome";
import { climbToRoot, hashLeaf, hashTree, proveLeaf } from "@/lib/shared/seal/evidence-tree";
import { readSealDate } from "@/lib/shared/seal/seal-date";
import { readDollarCents } from "@/lib/shared/stellar/dollars";
import { addressToScVal, ledger } from "@/lib/shared/stellar/ledger";
import { linkToTransaction, SEAL_CONTRACT_ID, STELLAR } from "@/lib/shared/stellar/network";
import { createSoftwarePasskey } from "./software-passkey";

const ORIGIN = "http://localhost:3000";
const RP_ID = "localhost";
const DAILY_LIMIT_CENTS = 30_00;
const startedAt = performance.now();

const server = Bun.serve({
  port: 0,
  idleTimeout: 120,
  routes: {
    "/api/sponsor": { POST: sponsorCall },
    "/api/test-dollars": { POST: giveTestDollars },
  },
});
const sponsorUrl = `${server.url}api/sponsor`;

const say = (line: string) => {
  const seconds = ((performance.now() - startedAt) / 1000).toFixed(1).padStart(5);
  console.log(`${seconds} s  ${line}`);
};

const stop = (step: string, detail: string): never => {
  console.error(`[rehearse] ${step} failed: ${detail}`);
  process.exit(1);
};

const expectSuccess = <Value>(step: string, outcome: Outcome<Value, string>): Value =>
  outcome.ok ? outcome.value : stop(step, `${outcome.reason}, ${outcome.detail}`);

const expectRefusal = (step: string, outcome: Outcome<unknown, string>, errorCode: string) =>
  !outcome.ok && outcome.detail.includes(errorCode)
    ? say(`${step}: the ledger refused, as it should (${errorCode})`)
    : stop(step, outcome.ok ? "the ledger accepted it" : outcome.detail);

const openBoxFor = async (name: string) => {
  const passkeys = createSoftwarePasskey(ORIGIN);
  const kit = createBoxKit({ sponsorUrl, passkeys, rpId: RP_ID, origin: ORIGIN, storage: new MemoryStorage() });
  const box = expectSuccess(`${name}'s box`, await openNewBox(kit, name));
  say(`${name} opened a box with one fingerprint: ${linkToTransaction(box.hash)}`);
  return { name, kit, passkeys, ...box };
};

const rehearseSeal = async () => {
  const things = ["ring", "guitar", "sofa", "laptop"].map((name) =>
    utf8ToBytes(JSON.stringify([name, bytesToHex(randomBytes(32))])),
  );
  const leaves = things.map(hashLeaf);
  const seal = expectSuccess("Sealing", await sealFingerprint(sponsorUrl, hashTree(leaves)));
  say(`Four photos were sealed on ${seal.sealedAt.toISOString()}: ${linkToTransaction(seal.hash)}`);

  const ring = leaves[0] ?? stop("Proof", "no photo");
  const date = expectSuccess("Checking the ring", await readSealDate(climbToRoot(ring, proveLeaf(leaves, 0))));
  if (date?.getTime() !== seal.sealedAt.getTime()) stop("Checking the ring", `the ledger said ${date?.toISOString()}`);
  say("The insurer checked the ring alone, without an account, and saw the same date");

  const swappedPhoto = sha256(randomBytes(8));
  const fake = expectSuccess("Checking a fake", await readSealDate(climbToRoot(swappedPhoto, proveLeaf(leaves, 0))));
  if (fake) stop("Checking a fake", "the ledger gave it a date");
  say("A photo that was not sealed has no date");
};

const askForTestDollars = async (boxId: string) => {
  const response = await fetch(`${server.url}api/test-dollars`, { method: "POST", body: JSON.stringify({ boxId }) });
  if (!response.ok) stop("Test dollars", await response.text());
};

const rehearseCashBox = async () => {
  const [sam, maya, leo] = await Promise.all([openBoxFor("Sam"), openBoxFor("Maya"), openBoxFor("Leo")]);
  const friends: Friend[] = [maya, leo];

  const [keyOutcome] = await Promise.all([
    giveKeyToFriends(sam.kit, friends, DAILY_LIMIT_CENTS),
    askForTestDollars(sam.boxId),
  ]);
  const key = expectSuccess("Friends' key", keyOutcome);
  say(`Sam gave Maya and Leo a key for $30 a day: ${linkToTransaction(key.hash)}`);
  say(`Sam's box holds $${expectSuccess("Balance", await readDollarCents(sam.boxId)) / 100} in test dollars`);

  const signers = expectSuccess("Reading the key", await readFriendsOfBox(sam.boxId, key.ruleId));
  const tap = async (authorization: string, passkeys: PasskeyPrompt) =>
    expectSuccess("Fingerprint", await signOpening({ authorization, ruleId: key.ruleId, signers, passkeys, rpId: RP_ID }));
  const askFor = async (cents: number) =>
    expectSuccess("Request", await draftOpening({ boxId: sam.boxId, recipient: maya.boxId, cents }));

  say("Sam's phone has burned. Maya asks for $20");
  const signedByMaya = await tap(await askFor(20_00), maya.passkeys);
  expectRefusal("Maya alone", await payOpening(sponsorUrl, signedByMaya), "#3202");

  const signedByBoth = await tap(signedByMaya, leo.passkeys);
  const opening = expectSuccess("Reading the request", readOpening(signedByBoth));
  say(`Leo sees $${opening.cents / 100} for Maya's box and adds a fingerprint. ${opening.signedBy.length} friends signed`);
  const paid = expectSuccess("Paying", await payOpening(sponsorUrl, signedByBoth));
  say(`The box paid $20 to Maya: ${linkToTransaction(paid.hash)}`);

  const tooMuch = await tap(await tap(await askFor(15_00), maya.passkeys), leo.passkeys);
  expectRefusal("Another $15 on the same day", await payOpening(sponsorUrl, tooMuch), "#3221");

  const refund = await tap(await tap(await askFor(5_00), maya.passkeys), leo.passkeys);
  const ownPayment = expectSuccess("Paying alone", await payFromBox(sam.kit, leo.boxId, 25_00));
  say(`Sam's own fingerprint pays $25 alone, past the friends' limit: ${linkToTransaction(ownPayment)}`);
  const returned = expectSuccess("Taking the key back", await takeKeyBack(sam.kit, key.ruleId));
  say(`Sam took the key back: ${linkToTransaction(returned.hash)}`);
  expectRefusal("Maya and Leo without a key", await payOpening(sponsorUrl, refund), "#3000");

  const [left, received] = await Promise.all([readDollarCents(sam.boxId), readDollarCents(maya.boxId)]);
  say(`Sam's box: $${expectSuccess("Balance", left) / 100}. Maya's box: $${expectSuccess("Balance", received) / 100}`);
};

const writeCall = (contractId: string, functionName: string, ...args: xdr.ScVal[]) => {
  const { body } = new Contract(contractId).call(functionName, ...args);
  return body.type === "invokeHostFunction"
    ? body.invokeHostFunctionOp.hostFunction
    : stop(functionName, "the call could not be written");
};

const rehearseTheft = async () => {
  const [payer = stop("Theft", "no payer")] = drawPayers();
  const theft = writeCall(
    Asset.native().contractId(STELLAR.passphrase),
    "transfer",
    addressToScVal(payer.publicKey()),
    addressToScVal(Keypair.random().publicKey()),
    nativeToScVal(10_000_000n, { type: "i128" }),
  );
  expectRefusal("A thief asks our fee payer for its own money", await sendAndPay([payer], theft, []), "Auth");
};

const rehearseCollision = async () => {
  const samePayer = Keypair.random();
  await ledger.requestAirdrop(samePayer.publicKey());
  const sealFromSamePayer = () => {
    const seal = writeCall(SEAL_CONTRACT_ID, "seal", nativeToScVal(randomBytes(32), { type: "bytes" }));
    return sendAndPay([samePayer, Keypair.random()], seal, []);
  };
  const outcomes = await Promise.all([sealFromSamePayer(), sealFromSamePayer()]);
  outcomes.forEach((outcome) => expectSuccess("Two calls at once", outcome));
  say("Two people drew the same fee payer at the same moment, and both calls reached the ledger");
};

await Promise.all([rehearseSeal(), rehearseCashBox(), rehearseTheft(), rehearseCollision()]);
say("Everything worked");
process.exit(0);
