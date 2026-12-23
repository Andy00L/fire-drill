#![no_std]

use soroban_sdk::{BytesN, Env, contract, contractevent, contractimpl};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Sealed {
    #[topic]
    pub fingerprint: BytesN<32>,
    pub sealed_at: u64,
}

#[contract]
pub struct FireSeal;

#[contractimpl]
impl FireSeal {
    /// Stores the ledger's close time next to a fingerprint and returns it, in Unix seconds.
    ///
    /// A fingerprint keeps its first date. The contract has no owner and no upgrade function,
    /// so nobody can move a date, remove it or replace this code.
    pub fn seal(env: Env, fingerprint: BytesN<32>) -> u64 {
        let dates = env.storage().persistent();
        let sealed_at = dates.get(&fingerprint).unwrap_or_else(|| {
            let sealed_at = env.ledger().timestamp();
            dates.set(&fingerprint, &sealed_at);
            Sealed {
                fingerprint: fingerprint.clone(),
                sealed_at,
            }
            .publish(&env);
            sealed_at
        });

        let longest_lifetime = env.storage().max_ttl();
        dates.extend_ttl(&fingerprint, longest_lifetime, longest_lifetime);
        env.storage()
            .instance()
            .extend_ttl(longest_lifetime / 2, longest_lifetime);

        sealed_at
    }

    /// Reads when a fingerprint was first sealed, in Unix seconds, or `None` if it never was.
    pub fn sealed_at(env: Env, fingerprint: BytesN<32>) -> Option<u64> {
        env.storage().persistent().get(&fingerprint)
    }
}

#[cfg(test)]
mod test;
