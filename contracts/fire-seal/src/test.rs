use soroban_sdk::{
    BytesN, Env, Event,
    testutils::{Events, Ledger, storage::Persistent},
};

use crate::{FireSeal, FireSealClient, Sealed};

const CHRISTMAS_EVE: u64 = 1_798_070_400;
const ONE_YEAR_SECONDS: u64 = 365 * 24 * 60 * 60;
const ONE_YEAR_LEDGERS: u32 = 365 * 17_280;

fn deploy_on(date: u64) -> (Env, FireSealClient<'static>) {
    let env = Env::default();
    env.ledger().set_timestamp(date);
    let contract_id = env.register(FireSeal, ());
    let client = FireSealClient::new(&env, &contract_id);
    (env, client)
}

fn let_years_pass(env: &Env, years: u32) {
    env.ledger().with_mut(|ledger| {
        ledger.timestamp += u64::from(years) * ONE_YEAR_SECONDS;
        ledger.sequence_number += years * ONE_YEAR_LEDGERS;
    });
}

fn fingerprint_of(env: &Env, photo: u8) -> BytesN<32> {
    BytesN::from_array(env, &[photo; 32])
}

#[test]
fn a_fingerprint_gets_the_date_of_the_ledger() {
    let (env, client) = deploy_on(CHRISTMAS_EVE);
    let ring = fingerprint_of(&env, 1);

    assert_eq!(client.seal(&ring), CHRISTMAS_EVE);
    assert_eq!(client.sealed_at(&ring), Some(CHRISTMAS_EVE));
}

#[test]
fn sealing_again_keeps_the_first_date() {
    let (env, client) = deploy_on(CHRISTMAS_EVE);
    let ring = fingerprint_of(&env, 1);
    client.seal(&ring);

    let_years_pass(&env, 1);

    assert_eq!(client.seal(&ring), CHRISTMAS_EVE);
    assert_eq!(client.sealed_at(&ring), Some(CHRISTMAS_EVE));
}

#[test]
fn a_fingerprint_that_was_never_sealed_has_no_date() {
    let (env, client) = deploy_on(CHRISTMAS_EVE);
    client.seal(&fingerprint_of(&env, 1));

    assert_eq!(client.sealed_at(&fingerprint_of(&env, 2)), None);
}

#[test]
fn a_photo_taken_after_the_fire_gets_the_later_date() {
    let (env, client) = deploy_on(CHRISTMAS_EVE);
    client.seal(&fingerprint_of(&env, 1));

    let_years_pass(&env, 1);

    assert_eq!(
        client.seal(&fingerprint_of(&env, 2)),
        CHRISTMAS_EVE + ONE_YEAR_SECONDS
    );
}

#[test]
fn a_date_can_still_be_read_after_ten_years() {
    let (env, client) = deploy_on(CHRISTMAS_EVE);
    let ring = fingerprint_of(&env, 1);
    client.seal(&ring);

    let_years_pass(&env, 10);

    assert_eq!(client.sealed_at(&ring), Some(CHRISTMAS_EVE));
}

#[test]
fn a_seal_is_paid_for_as_long_as_the_network_allows() {
    let (env, client) = deploy_on(CHRISTMAS_EVE);
    let ring = fingerprint_of(&env, 1);
    client.seal(&ring);

    let ledgers_left = env.as_contract(&client.address, || {
        env.storage().persistent().get_ttl(&ring)
    });
    assert_eq!(ledgers_left, env.storage().max_ttl());
}

#[test]
fn only_the_first_seal_is_announced() {
    let (env, client) = deploy_on(CHRISTMAS_EVE);
    let ring = fingerprint_of(&env, 1);

    client.seal(&ring);
    let announced = Sealed {
        fingerprint: ring.clone(),
        sealed_at: CHRISTMAS_EVE,
    };
    assert_eq!(
        env.events().all(),
        [announced.to_xdr(&env, &client.address)]
    );

    client.seal(&ring);
    assert!(env.events().all().events().is_empty());
}
