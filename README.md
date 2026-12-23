# Fire Drill

Burn your home down on screen, before it happens for real. Drop in your home or renters policy, tap a disaster, and see which of your things the insurer would pay for, next to the sentence of your own policy that decides it. Your policy stays on your phone.

Built for the [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) hackathon. Work started on 22 December 2026.

![checks](https://github.com/Andy00L/fire-drill/actions/workflows/checks.yml/badge.svg)

## State of the work

| Part | State |
| --- | --- |
| Photo dates on Stellar | Works on testnet |
| Emergency cash box: your fingerprint, or two friends | Works on testnet |
| Reading a policy on the phone | Works on 40 of 41 public policies, with [limits](#what-the-reader-gets-wrong) |
| Deciding what is paid, denied or a fight | Works, not on screen yet |
| The website | Not started |

## How to run

You need [Bun](https://bun.sh) 1.4.3. No key, wallet or account is needed.

```bash
git clone https://github.com/Andy00L/fire-drill
cd fire-drill
bun install
bun run rehearse
```

`rehearse` plays the whole Stellar part on testnet in about a minute, with new test accounts and a software fingerprint sensor. It prints a link to every transaction and ends with `Everything worked`.

| Command | What it does |
| --- | --- |
| `bun run policies` | Downloads 41 real policies and reads them |
| `bun test` | Runs the offline tests |
| `bun run typecheck` and `bun run lint` | Check the types and the code rules |
| `cargo test` in `contracts/` | Runs the contract tests. You need Rust, and rustup picks version 1.99.1 |

## Reading a policy

The reader runs on your phone. It uses no AI service and no key, and it uploads nothing. This is possible because US insurers reuse a small number of standard texts.

1. [Read the PDF](src/lib/browser/policy/read-pdf.ts) column by column.
2. [Rebuild the numbered lists](src/lib/shared/policy/outline.ts), so that each line keeps the sentence that introduces it. "Flood" means one thing under "we cover" and the opposite under "we do not cover".
3. [Find the sentences](src/lib/shared/policy/reading.ts) that answer 20 questions, such as which causes are covered, how much is paid for a stolen ring, and what proof you must show.
4. [Stamp each thing](src/lib/shared/claim/stamp-home.ts) as paid, denied or a fight. Each stamp carries the sentence behind it and its page, or says that the policy has none.

`bun run policies` downloads 41 home, renters and condo policies that [Oklahoma](https://www.oid.ok.gov/consumers/home-insurance-policies/) and [Nevada](https://doi.nv.gov/Consumers/Homeowners-Insurance/Policy-Forms) publish for consumers. Add a name to see every sentence it picked, for example `bun run policies "State Farm renters"`.

### What the reader gets wrong

- **It can pick a wrong sentence.** We tried it on 12 policies that we had not used to write the rules, and checked its 240 answers by hand: 219 were right. Nine of those policies share most of their text with one it already knew. On the three others it got 45 of 60. We fixed those mistakes afterwards, but a new insurer will bring new ones, so read the sentence next to each stamp.
- It reads US home, renters and condo policies in English. It refuses scanned pictures and policies for other things.
- It does not see add-ons to your policy, or the numbers on its first page. You type those in.
- The value of used things is an estimate. It takes the lifespans from [United Policyholders](https://uphelp.org/wp-content/uploads/2020/09/UP-Depreciation-Schedule.pdf) and removes an equal part of the price each year. Your insurer has its own table.

## Photo dates

An insurer can say that you took a photo after the fire, or that you added the ring later. So the app hashes all your photos into one fingerprint, and [a contract](contracts/fire-seal/src/lib.rs) stores the date on which the ledger first saw it.

- The contract has no owner and no upgrade function. Nobody can change a date, and that includes us.
- You can show the insurer one photo and keep the others private. The photos sit in a [hash tree](src/lib/shared/seal/evidence-tree.ts) that follows RFC 6962.
- A seal proves that a photo existed on that day. It does not prove that you still owned the ring on the day of the fire.

The contract's own source code is sealed too. You can check its date without our site and without an account, with the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.1.0:

```bash
stellar contract invoke --network testnet --send no \
  --id CCQ3QFZMCSBAIIABSKKBXI2IJFVLTNLPC5A5MV7E2NRJZE4OVALMBCID \
  --source-account GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF \
  -- sealed_at --fingerprint "$(sha256sum contracts/fire-seal/src/lib.rs | cut -d' ' -f1)"
```

It prints `1798047708`, which is 23 December 2026, 17:41:48 UTC.

## Emergency cash box

After a fire you may have no phone, no cards and no cash. The box is a [smart account](https://github.com/OpenZeppelin/stellar-contracts) with two rules, and the ledger enforces both.

- **Your fingerprint** pays any amount.
- **Any two of your friends together** can pay out up to a daily limit that you choose. One friend alone is refused, and so is anything other than a payment.

Friends need no wallet. Each friend signs on their own phone, and the half-signed request travels as text, so no server of ours holds it. Our account pays the network fees, and it [refuses every other call](src/lib/server/sponsor/sponsored-call.ts).

The money is Circle's test USDC. The [smart account kit](https://github.com/stellar/smart-account-kit) has had no audit, so this stays on testnet.

## On testnet

| What | Where |
| --- | --- |
| Seal contract | [CCQ3QFZM...OVALMBCID](https://stellar.expert/explorer/testnet/contract/CCQ3QFZMCSBAIIABSKKBXI2IJFVLTNLPC5A5MV7E2NRJZE4OVALMBCID) |
| Four photos sealed | [1741fe6b...](https://stellar.expert/explorer/testnet/tx/1741fe6bd388012b46355d9a010423fd4e146f261f2c80436860c2ccc38a3809) |
| A box opened with one fingerprint | [273947a5...](https://stellar.expert/explorer/testnet/tx/273947a5239c29fe3320f5db9e8e28f0ce982d01ff8dfb6323ad78adbefb09af) |
| Two friends get a key for $30 a day | [e4bb29bd...](https://stellar.expert/explorer/testnet/tx/e4bb29bd67622f0fdccbb2fc452a9f2eb8b12ccc2bf1d9bf17fda37fd34b8b66) |
| Two friends pay out $20 | [62784a14...](https://stellar.expert/explorer/testnet/tx/62784a148613e4d79ae66d9194e7204e0eedbc0360d4a399a24063c4e53dada3) |

GitHub compiles the contract from this repository and signs the result. `gh attestation verify fire_seal.wasm --repo Andy00L/fire-drill` checks the file, and its hash is in [contracts/deployments.json](contracts/deployments.json).

## Where things are

| Folder | What is inside |
| --- | --- |
| `contracts/` | The seal contract in Rust, its tests and its testnet address |
| `src/lib/browser/` | Code that runs on the phone: the PDF reader, the cash box and sealing |
| `src/lib/server/` | Code that runs on the server: the fee payer |
| `src/lib/shared/` | Code that both sides use: the policy rules, the stamps and the Stellar addresses |
| `scripts/` | The rehearsal, and the check on real policies |

## License

[MIT](LICENSE)
