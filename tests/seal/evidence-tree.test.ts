import { describe, expect, test } from "bun:test";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { climbToRoot, hashLeaf, hashTree, proveLeaf } from "@/lib/shared/seal/evidence-tree";

/** From https://github.com/google/certificate-transparency/blob/master/cpp/merkletree/merkle_tree_test.cc */
const REFERENCE_LEAVES = [
  "",
  "00",
  "10",
  "2021",
  "3031",
  "40414243",
  "5051525354555657",
  "606162636465666768696a6b6c6d6e6f",
].map((content) => hashLeaf(hexToBytes(content)));

const REFERENCE_ROOTS = [
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "6e340b9cffb37a989ca544e6bb780a2c78901d3fb33738768511a30617afa01d",
  "fac54203e7cc696cf0dfcb42c92a1d9dbaf70ad9e621f4bd8d98662f00e3c125",
  "aeb6bcfe274b70a14fb067a5e5578264db0fa9b51af5e0ba159158f329e06e77",
  "d37ee418976dd95753c1c73862b9398fa2a2cf9b4ff0fdfe8b30cd95209614b7",
  "4e3bbb1f7b478dcfe71fb631631519a3bca12c9aefca1612bfce4c13a86264d4",
  "76e67dadbcdf1e10e1b74ddc608abd2f98dfb16fbce75277b5232a127f2087ef",
  "ddb89be403809e325750d3d263cd78929c2942b7942a34b77e122c9594a74c8c",
  "5dc9da79a70659a9ad559cb701ded9a2ab9d823aad2f4960cfe370eff4604328",
];

describe("the evidence tree", () => {
  test("gives the roots published with Certificate Transparency", () => {
    REFERENCE_ROOTS.forEach((root, leafCount) => {
      expect(bytesToHex(hashTree(REFERENCE_LEAVES.slice(0, leafCount)))).toBe(root);
    });
  });

  test("proves every leaf of every tree on its own", () => {
    for (let leafCount = 1; leafCount <= REFERENCE_LEAVES.length; leafCount += 1) {
      const leaves = REFERENCE_LEAVES.slice(0, leafCount);
      const roots = leaves.map((leaf, leafIndex) => bytesToHex(climbToRoot(leaf, proveLeaf(leaves, leafIndex))));
      expect(roots).toEqual(leaves.map(() => REFERENCE_ROOTS[leafCount] ?? ""));
    }
  });

  test("refuses a photo that was not in the tree", () => {
    const [ring = new Uint8Array(), ...others] = REFERENCE_LEAVES;
    const proof = proveLeaf([ring, ...others], 0);
    const swappedPhoto = hashLeaf(hexToBytes("ff"));
    expect(bytesToHex(climbToRoot(swappedPhoto, proof))).not.toBe(bytesToHex(hashTree(REFERENCE_LEAVES)));
  });
});
