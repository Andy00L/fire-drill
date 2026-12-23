import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes } from "@noble/hashes/utils.js";

/** The hashing rules of RFC 6962, section 2.1: https://www.rfc-editor.org/rfc/rfc6962#section-2.1 */
const LEAF_PREFIX = Uint8Array.of(0);
const BRANCH_PREFIX = Uint8Array.of(1);

export type ProofStep = { side: "left" | "right"; hash: Uint8Array };

const hashBranch = (left: Uint8Array, right: Uint8Array) => sha256(concatBytes(BRANCH_PREFIX, left, right));

const findSplit = (leafCount: number) => {
  let split = 1;
  while (split * 2 < leafCount) split *= 2;
  return split;
};

export const hashLeaf = (content: Uint8Array) => sha256(concatBytes(LEAF_PREFIX, content));

export const hashTree = (leaves: Uint8Array[]): Uint8Array => {
  if (leaves.length < 2) return leaves[0] ?? sha256(new Uint8Array());
  const split = findSplit(leaves.length);
  return hashBranch(hashTree(leaves.slice(0, split)), hashTree(leaves.slice(split)));
};

export const proveLeaf = (leaves: Uint8Array[], leafIndex: number): ProofStep[] => {
  if (leaves.length < 2) return [];
  const split = findSplit(leaves.length);
  const before = leaves.slice(0, split);
  const after = leaves.slice(split);
  return leafIndex < split
    ? [...proveLeaf(before, leafIndex), { side: "right", hash: hashTree(after) }]
    : [...proveLeaf(after, leafIndex - split), { side: "left", hash: hashTree(before) }];
};

export const climbToRoot = (leaf: Uint8Array, proof: ProofStep[]) =>
  proof.reduce(
    (current, step) => (step.side === "left" ? hashBranch(step.hash, current) : hashBranch(current, step.hash)),
    leaf,
  );
