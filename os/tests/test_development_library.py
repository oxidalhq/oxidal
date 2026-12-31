# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('development_library', Path(__file__).parents[1] / 'scripts/development_library.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class DevelopmentLibraryTests(unittest.TestCase):
    def archive(self, path, extra, version=1):
        with tarfile.open(path, 'w') as tar:
            entries = [('manifest.json', json.dumps({'format': version, 'content': 'Oxidal library backup'}).encode()), ('presets', None), *extra]
            for name, data in entries:
                info = tarfile.TarInfo(name)
                if data is None:
                    info.type = tarfile.DIRTYPE
                elif isinstance(data, tarfile.TarInfo):
                    tar.addfile(data)
                    continue
                else:
                    info.size = len(data)
                tar.addfile(info, io.BytesIO(data) if data is not None else None)

    def test_preserves_library_and_strips_credentials_and_autostart(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, target = root / 'backup.tar', root / 'overlay.tar'
            self.archive(source, [('presets/audition-models/sample.wav', b'IR bytes'),
                ('presets/accounts/tone3000-account.json', b'secret'),
                ('presets/boot-audio.json', b'autostart'), ('mappings.json', b'{}')])
            report = module.overlay(source, target)
            self.assertEqual([f['path'] for f in report['files']], ['presets/audition-models/sample.wav', 'mappings.json'])
            with tarfile.open(target) as tar:
                self.assertEqual(tar.extractfile('var/lib/oxidal/presets/audition-models/sample.wav').read(), b'IR bytes')
                self.assertFalse(any('accounts' in n or 'boot-audio' in n for n in tar.getnames()))
                self.assertTrue(all(m.uid == 0 and m.gid == 0 for m in tar))
            with self.assertRaises(ValueError):
                module.overlay(source, target)

    def test_rejects_before_output_for_unsafe_paths_duplicates_links_and_collisions(self):
        link = tarfile.TarInfo('presets/link')
        link.type, link.linkname = tarfile.SYMTYPE, '/etc'
        for entries in [[('presets/../escape', b'x')], [('presets/a', b'x'), ('presets/a', b'y')],
                        [('presets/link', link)], [('presets/file', b'x'), ('presets/file/child', b'y')]]:
            with self.subTest(entries=entries), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                self.archive(root / 'backup.tar', entries)
                with self.assertRaises(ValueError):
                    module.overlay(root / 'backup.tar', root / 'overlay.tar')
                self.assertFalse((root / 'overlay.tar').exists())

    def test_strips_assistant_keys_and_working_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.archive(root / 'backup.tar', [('presets/assistants.json', b'keys'),
                ('presets/.library.lock', b''), ('presets/last-graph-session.json', b'{}'),
                ('presets/rig-sessions/one.json', b'{}'), ('presets/library.json', b'{}')])
            report = module.overlay(root / 'backup.tar', root / 'overlay.tar')
            self.assertEqual([f['path'] for f in report['files']], ['presets/library.json'])
            self.assertNotIn(b'keys', (root / 'overlay.tar').read_bytes())

    def test_chord_sheets_become_the_file_the_unit_reads(self):
        sheets = {'schema': 1, 'sheets': [{'id': '01J00000000000000000000000', 'title': 'Caf\u00e9'}], 'links': []}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.archive(root / 'backup.tar', [('chord-sheets.json', json.dumps(sheets).encode())])
            module.overlay(root / 'backup.tar', root / 'overlay.tar')
            with tarfile.open(root / 'overlay.tar') as tar:
                self.assertNotIn('var/lib/oxidal/chord-sheets.json', tar.getnames())
                registry = json.load(tar.extractfile('var/lib/oxidal/media/chord-sheets.json'))
            self.assertRegex(registry.pop('revision'), '^[0-7][0-9A-HJKMNP-TV-Z]{25}$')
            self.assertEqual(registry, sheets)

    def test_rejects_damaged_chord_sheets_before_output(self):
        for data in [b'[]', b'{"schema":2,"sheets":[],"links":[]}', b'not json']:
            with self.subTest(data=data), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                self.archive(root / 'backup.tar', [('chord-sheets.json', data)])
                with self.assertRaises(ValueError):
                    module.overlay(root / 'backup.tar', root / 'overlay.tar')
                self.assertFalse((root / 'overlay.tar').exists())

    def checked(self, path, files, change=None):
        """A format 2 backup with recordings and its checksum list."""
        rows = [{'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()} for name, data in files]
        if change:
            change(rows)
        self.archive(path, [*files, ('checksums.json', json.dumps({'files': rows}).encode())], version=2)

    def test_format_2_brings_recordings_and_checks_every_file(self):
        files = [('presets/library.json', b'{}'), ('media/assets/01J00000000000000000000000/original.wav', b'RIFF'),
                 ('media/song-links.json', b'{}'), ('media/incoming/part', b'unfinished')]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.checked(root / 'backup.tar', files)
            module.overlay(root / 'backup.tar', root / 'overlay.tar')
            with tarfile.open(root / 'overlay.tar') as tar:
                names = tar.getnames()
            self.assertIn('var/lib/oxidal/media/assets/01J00000000000000000000000/original.wav', names)
            self.assertFalse(any('incoming' in name for name in names))

            def damage(rows):
                rows[1]['sha256'] = '0' * 64
            self.checked(root / 'damaged.tar', files, damage)
            with self.assertRaisesRegex(ValueError, 'damaged'):
                module.overlay(root / 'damaged.tar', root / 'damaged-overlay.tar')
            self.assertFalse((root / 'damaged-overlay.tar').exists())

    def test_refuses_a_cut_short_or_newer_backup(self):
        for version, message in [(2, 'cut short'), (3, 'newer')]:
            with self.subTest(version=version), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                self.archive(root / 'backup.tar', [('presets/library.json', b'{}')], version=version)
                with self.assertRaisesRegex(ValueError, message):
                    module.overlay(root / 'backup.tar', root / 'overlay.tar')
