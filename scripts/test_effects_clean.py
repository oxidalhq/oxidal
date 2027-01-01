# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

"""Clean code rule for Oxidal's own effects. See docs/native-effects.md."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Oxidal's own effects in Rust, and the crates they share.
CRATES = [
    'oxidal-dsp', 'oxidal-lv2-plugin', 'oxidal-bloom', 'oxidal-sustain',
    'oxidal-echo', 'oxidal-motion', 'oxidal-moment', 'oxidal-fuzz', 'oxidal-wah',
    'oxidal-filter', 'oxidal-gate', 'oxidal-compressor', 'oxidal-eq', 'oxidal-overdrive',
    'oxidal-hum',
]
# Earlier original effects in C++.
NATIVE = ['hold', 'swell']
# Effects whose REFERENCES.md must match its table to its numbered list.
NUMBERED_REFERENCES = [
    'oxidal-gate', 'oxidal-compressor', 'oxidal-eq', 'oxidal-overdrive', 'oxidal-hum',
]
NAMES = re.compile(
    r'strymon|big ?sky|capistan|volante|sustainiac|freqout|guitarix|freeverb|'
    r'cloud ?seed|dragonfly|airwindows|rakarrack|\bjuce\b|\bfaust\b|daisysp',
    re.IGNORECASE,
)
TEXT = {'.rs', '.toml', '.ttl', '.md', '.cpp', '.hpp', '.h', '.txt', ''}


def dependencies(manifest: str):
    """Names in every dependency table of a Cargo manifest."""
    names, inside = [], False
    for line in manifest.splitlines():
        header = re.match(r'\s*\[([^\]]+)\]', line)
        if header:
            inside = header.group(1).split('.')[-1].endswith('dependencies')
        elif inside and (entry := re.match(r'\s*([A-Za-z0-9_-]+)\s*[.=]', line)):
            names.append(entry.group(1))
    return names


def directories():
    return [ROOT / 'crates' / name for name in CRATES] + [ROOT / 'native' / name for name in NATIVE]


def reference_problems(text: str):
    """What is wrong between the `[n]` in the table and the list under "## References"."""
    table, _, listed = text.partition('\n## References\n')
    cited = {int(n) for line in table.splitlines() if line.startswith('|') for n in re.findall(r'\[(\d+)\]', line)}
    # A source starts with its number and may run over several lines.
    sources = [
        (int(n), source)
        for n, source in re.findall(r'^(\d+)\. (.*?)(?=^\d+\. |^#|\Z)', listed, re.MULTILINE | re.DOTALL)
    ]
    numbers = [n for n, _ in sources]
    problems = [] if sources else ['no numbered list under "## References"']
    problems += [f'[{n}] is cited but not listed' for n in sorted(cited - set(numbers))]
    problems += [f'{n} is listed but not cited' for n in sorted(set(numbers) - cited)]
    problems += [f'{n} is listed twice' for n in sorted({n for n in numbers if numbers.count(n) > 1})]
    problems += [f'{n} has no link' for n, source in sources if not re.search(r'https?://[^\s>)]+', source)]
    return problems


class EffectsCleanTests(unittest.TestCase):
    def test_notice_states_original_code(self):
        for directory in directories():
            notice = (directory / 'NOTICE').read_text()
            self.assertIn('Original code', notice, directory.name)
            self.assertIn('No third-party DSP', notice, directory.name)

    def test_references_file_exists(self):
        for directory in directories():
            record = directory / 'REFERENCES.md'
            self.assertTrue(record.is_file(), f'{directory.name}: REFERENCES.md is missing')
            rows = [line for line in record.read_text().splitlines() if line.startswith('| ')]
            self.assertGreaterEqual(len(rows), 3, f'{directory.name}: references table is empty')

    def test_references_match_the_table(self):
        for name in NUMBERED_REFERENCES:
            text = (ROOT / 'crates' / name / 'REFERENCES.md').read_text()
            self.assertEqual(reference_problems(text), [], name)

    def test_reference_check_finds_each_mistake(self):
        table = '| Part | Source |\n| --- | --- |\n| Level | Smith [1] and Jones [2] |\n'
        good = '1. Smith, a book.\n   <https://example.org/a>\n2. Jones. <https://example.org/b>\n'
        self.assertEqual(reference_problems(f'{table}\n## References\n\n{good}'), [])
        for listed, problem in [
            ('', 'no numbered list'),
            ('1. Smith. <https://example.org/a>\n', '[2] is cited but not listed'),
            (good + '3. Other. <https://example.org/c>\n', '3 is listed but not cited'),
            (good + '2. Again. <https://example.org/c>\n', '2 is listed twice'),
            (good.replace('<https://example.org/b>', ''), '2 has no link'),
        ]:
            problems = reference_problems(f'{table}\n## References\n\n{listed}')
            self.assertTrue(any(problem in p for p in problems), (problem, problems))

    def test_rust_effects_depend_only_on_oxidal_crates(self):
        for name in CRATES:
            for dependency in dependencies((ROOT / 'crates' / name / 'Cargo.toml').read_text()):
                self.assertIn(dependency, CRATES, f'{name} depends on {dependency}')
            self.assertFalse((ROOT / 'crates' / name / 'build.rs').exists(), f'{name}: build script')

    def test_unsafe_code_stays_in_the_plugin_interface(self):
        for name in CRATES:
            if name == 'oxidal-lv2-plugin':
                continue
            for source in (ROOT / 'crates' / name).rglob('*.rs'):
                text = source.read_text()
                self.assertNotIn('unsafe', text.replace('unsafe_code', ''), str(source.relative_to(ROOT)))

    def test_no_maker_or_third_party_names(self):
        for directory in directories():
            for path in directory.rglob('*'):
                if path.is_file() and path.suffix in TEXT:
                    match = NAMES.search(path.read_text(errors='ignore'))
                    self.assertIsNone(match, f'{path.relative_to(ROOT)}: "{match.group(0) if match else ""}"')


if __name__ == '__main__':
    unittest.main()
