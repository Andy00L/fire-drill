import { succeed, type Outcome } from "@/lib/shared/outcome";
import { addressToScVal, readContract, type ReadFailure } from "@/lib/shared/stellar/ledger";
import { TEST_DOLLAR_CONTRACT_ID, unitsToCents } from "@/lib/shared/stellar/network";

export const readDollarCents = async (address: string): Promise<Outcome<number, ReadFailure>> => {
  const balance = await readContract(TEST_DOLLAR_CONTRACT_ID, "balance", [addressToScVal(address)]);
  return balance.ok ? succeed(typeof balance.value === "bigint" ? unitsToCents(balance.value) : 0) : balance;
};
