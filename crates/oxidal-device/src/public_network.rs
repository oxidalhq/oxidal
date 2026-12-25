// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

//! Fixed, bounded NetworkManager queries. The appliance helper can read the
//! system bus even when the dynamic audio service account cannot.
//! @see docs/device-service.md
use crate::NetworkState;
mod addresses;
mod hotspot;
mod saved_names;

#[derive(Debug, Default)]
pub struct Readback {
    addresses: addresses::NetworkAddresses,
    hotspot: hotspot::HotspotReadback,
    names: saved_names::SavedNetworkNames,
}
impl Readback {
    pub async fn enrich(&self, state: &mut NetworkState) {
        // The helper always supplies either a public hotspot or a read error.
        // Never replace its answer with a second query from the HTTP process.
        if !state.available || state.hotspot.is_some() || state.hotspot_message.is_some() {
            return;
        }
        let identifiers = state
            .saved
            .iter()
            .filter(|profile| profile.managed)
            .map(|profile| profile.uuid.clone())
            .collect::<Vec<_>>();

        let ((), hotspot, names) = tokio::join!(
            self.addresses.enrich(state),
            self.hotspot.current(),
            self.names.current(&identifiers),
        );
        for profile in &mut state.saved {
            profile.ssid = if profile.managed {
                names
                    .as_ref()
                    .ok()
                    .and_then(|values| values.get(&profile.uuid))
                    .cloned()
            } else {
                None
            };
        }
        state.saved_message = names.err().map(str::to_owned);
        match hotspot {
            Ok(value) => {
                state.hotspot = Some(value);
                state.hotspot_message = None;
            }
            Err(error) => {
                state.hotspot = None;
                state.hotspot_message = Some(error.into());
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn helper_readback_survives_the_http_bridge() {
        let mut state = NetworkState {
            available: true,
            hotspot: Some(crate::Hotspot {
                ssid: "Gig".into(),
                channel: 6,
            }),
            ..Default::default()
        };
        Readback::default().enrich(&mut state).await;
        assert_eq!(state.hotspot.unwrap().channel, 6);
        assert!(state.address_message.is_none());
        let mut failure = NetworkState {
            available: true,
            hotspot_message: Some("Unavailable".into()),
            ..Default::default()
        };
        Readback::default().enrich(&mut failure).await;
        assert_eq!(failure.hotspot_message.as_deref(), Some("Unavailable"));
    }
}
