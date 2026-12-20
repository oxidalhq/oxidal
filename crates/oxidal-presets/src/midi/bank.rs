//! A program layout is tied to an input port and channel, independent of library order.
//! @see docs/interface.md
use super::*;

/// Wire programs start at zero. Scenes come first, followed by stable bank entry IDs.
/// An unassigned position stays empty rather than falling through to the set list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BankProfile {
    pub input: String,
    pub channel: u8,
    pub scenes: u8,
    pub entries: Vec<Option<String>>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub chocolate: bool,
}

impl Book {
    pub(super) fn validate_bank_profiles(&self) -> Result<()> {
        if self.bank_profiles.is_empty() {
            return Ok(());
        }
        if self.bank_profiles.len() > oxidal_audio::midi::MAX_INPUTS {
            return Err(Error::Invalid("Too many MIDI bank profiles"));
        }
        for (index, profile) in self.bank_profiles.iter().enumerate() {
            let count = usize::from(profile.scenes) + profile.entries.len();
            if !(1..=128).contains(&count)
                || profile.scenes > 64
                || !(1..=16).contains(&profile.channel)
                || (profile.chocolate && (profile.scenes != 4 || profile.entries.len() != 4))
                || self.bank_profiles[..index]
                    .iter()
                    .any(|p| p.input == profile.input)
                || profile
                    .entries
                    .iter()
                    .flatten()
                    .any(|id| LibraryKind::Rig.key(id).is_err())
            {
                return Err(Error::Invalid("Invalid Gapless Bank program assignments"));
            }
            Settings {
                input: profile.input.clone(),
                channel: profile.channel,
                bindings: vec![],
                branch_bindings: vec![],
                parameter_bindings: vec![],
                extra_inputs: vec![],
            }
            .validate()
            .map_err(|_| Error::Invalid("Invalid Gapless Bank controller"))?;
        }
        // Preset bindings are consumed inside the worker before the device sees them.
        // Refuse collisions instead of triggering a second action or silently deleting one.
        let chocolate = self.bank_profiles.iter().any(|p| p.chocolate);
        for mapping in self.entries.values() {
            let cc_reserved = |cc| chocolate && matches!(cc, 2 | 3);
            if mapping.bindings.iter().any(|b| {
                b.program.is_some() && !mapping.off(AssignmentKind::Scene, b.program, None)
            }) {
                return Err(Error::Invalid(
                    "Disable preset Program bindings before using Gapless Bank programs",
                ));
            }
            if mapping.branch_bindings.iter().any(|b| {
                cc_reserved(b.controller)
                    && !mapping.off(AssignmentKind::Branch, None, Some(b.controller))
            }) || mapping.parameter_bindings.iter().any(|b| {
                cc_reserved(b.controller)
                    && !mapping.off(AssignmentKind::Parameter, None, Some(b.controller))
            }) || mapping.bindings.iter().any(|b| {
                b.controller.is_some_and(cc_reserved)
                    && !mapping.off(AssignmentKind::Scene, None, b.controller)
            }) {
                return Err(Error::Invalid(
                    "Chocolate bank changes need CC 2 and 3 free in preset mappings",
                ));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile() -> BankProfile {
        BankProfile {
            input: "hw:SINCO,0,0".into(),
            channel: 1,
            scenes: 4,
            chocolate: true,
            entries: vec![Some("a".repeat(64)), None, None, None],
        }
    }

    #[test]
    fn profiles_are_opt_in_preserved_by_older_clients_and_removable() {
        let store = MidiMapStore::new(super::super::tests::root("bank-profiles"));
        let mut map = store.snapshot().unwrap();
        assert!(map.bank_profiles.is_empty());
        for profiles in [Some(vec![profile()]), None, Some(vec![])] {
            let removing = profiles.as_ref().is_some_and(Vec::is_empty);
            let update = MidiMapUpdate {
                expected_revision: map.revision,
                input: Some(profile().input),
                channel: 1,
                template: None,
                navigation: Navigation::default(),
                extra_inputs: vec![],
                entries: vec![],
                saved_layouts: vec![],
                bank_profiles: profiles,
            };
            map = store.replace(update).unwrap();
            assert_eq!(map.bank_profiles.is_empty(), removing);
        }
    }

    #[test]
    fn reject_malformed_controllers_duplicate_sources_and_double_dispatch() {
        let mut book = Book {
            bank_profiles: vec![profile(), profile()],
            ..Book::default()
        };
        assert!(book.validate_bank_profiles().is_err());
        book.bank_profiles.pop();
        book.bank_profiles[0].entries.pop();
        assert!(book.validate_bank_profiles().is_err());
        book.bank_profiles = vec![profile()];
        book.entries.insert(
            "rig".into(),
            PresetMap {
                bindings: vec![Binding {
                    program: Some(0),
                    controller: None,
                    scene: "clean".into(),
                }],
                ..Default::default()
            },
        );
        assert!(book.validate_bank_profiles().is_err());
        book.entries.get_mut("rig").unwrap().disabled = vec![Disabled {
            kind: AssignmentKind::Scene,
            program: Some(0),
            controller: None,
        }];
        book.validate_bank_profiles().unwrap();
    }
}
