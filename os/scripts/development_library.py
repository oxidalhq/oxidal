# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

"""Sanitize a private library backup into an image overlay; never includes accounts.

Only use for owner-authorized development images, never public distribution.
The original archive remains a separate recovery copy. No arbitrary extraction.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import tarfile

# Sign-ins, assistant keys, logs and working files, by name directly in presets/.
OMIT = {'accounts', 'assistants.json', 'control-audit', 'monitor-history', 'native-runtime',
        'audio-runtime', 'rig-runtime', 'graph-runtime', 'create-runtime',
        'save-runtime', 'measurement-runtime', 'boot-audio.json', 'boot-follow.json',
        'pending-audio-change.json', 'level-survey.json', 'native-clipboard.json',
        'native-checkpoints', 'rig-sessions', 'rig-snapshots', 'capture-builds', 'audition'}
MEDIA = {'assets', 'songs', 'timelines', 'song-links.json'}
SHEETS = 'chord-sheets.json'
CHECKSUMS = 'checksums.json'
ROOTS = ('manifest.json', 'presets', 'mappings.json', SHEETS, CHECKSUMS, 'media')
MAX_BYTES = 16 * 1024**3
MAX_SHEETS_BYTES = 4 * 1024**2
MAX_CHECKSUMS_BYTES = 64 * 1024**2


def omitted(parts):
    """Whether a path is private to one unit, or only working state."""
    if parts[0] == 'presets' and len(parts) > 1:
        return parts[1] in OMIT or parts[1].startswith(('.', 'last-'))
    if parts[0] == 'media' and len(parts) > 1:
        return parts[1] not in MEDIA
    return False


def sheet_registry(data):
    """The unit's own chord sheet file, made from the copy a backup holds.

    The unit's file also has a revision: a 26-character identifier in Crockford
    base32. Taking it from the content keeps repeated builds identical.
    """
    archive = json.loads(data)
    if (not isinstance(archive, dict) or archive.get('schema') != 1
            or not isinstance(archive.get('sheets'), list) or not isinstance(archive.get('links'), list)):
        raise ValueError('Invalid chord sheets in this backup')
    number = int.from_bytes(hashlib.sha256(data).digest(), 'big')
    revision = '0' + ''.join('0123456789ABCDEFGHJKMNPQRSTVWXYZ'[(number >> (5 * i)) & 31] for i in range(25))
    return json.dumps({'schema': 1, 'revision': revision, 'sheets': archive['sheets'],
                       'links': archive['links']}, ensure_ascii=False, separators=(',', ':')).encode()


def sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(4 * 1024**2), b''):
            digest.update(block)
    return digest.hexdigest()


def inspect(archive):
    """Check every entry; return the ones to copy, the rig manifests and any checksums."""
    seen, selected, total, manifests = set(), [], 0, {}
    file_format, checksums = None, None
    members = archive.getmembers()
    if len(members) > 200000:
        raise ValueError('Library has too many archive entries')
    for entry in members:
        name = entry.name.rstrip('/')
        parts = name.split('/')
        if (not name or len(name) > 4096 or any(p in ('', '.', '..') for p in parts)
                or '\\' in name or any(ord(c) < 32 for c in name)
                or PurePosixPath(name).is_absolute() or name in seen):
            raise ValueError('Unsafe or duplicate library path')
        seen.add(name)
        if parts[0] not in ROOTS:
            raise ValueError('Unexpected library root')
        if parts[0] not in ('presets', 'media') and len(parts) != 1:
            raise ValueError('Unexpected root-file children')
        if not (entry.isfile() or entry.isdir()):
            raise ValueError('Library links/devices are not accepted')
        if entry.size < 0 or entry.size > 4 * 1024**3:
            raise ValueError('Invalid library file size')
        total += entry.size
        if total > MAX_BYTES:
            raise ValueError('Library exceeds private image budget')
        if name == 'manifest.json':
            if not entry.isfile() or entry.size > 65536:
                raise ValueError('Invalid library manifest')
            value = json.load(archive.extractfile(entry))
            if not isinstance(value, dict) or value.get('content') != 'Oxidal library backup':
                raise ValueError('Not an Oxidal library backup')
            file_format = value.get('format')
            if isinstance(file_format, int) and file_format > 2:
                raise ValueError('This backup was made by a newer Oxidal')
            if file_format not in (1, 2):
                raise ValueError('Not an Oxidal library backup')
            continue
        if name == CHECKSUMS:
            if not entry.isfile() or entry.size > MAX_CHECKSUMS_BYTES:
                raise ValueError('Invalid library checksums')
            rows = json.load(archive.extractfile(entry))['files']
            checksums = {row['path']: (row['bytes'], row['sha256']) for row in rows}
            continue
        if name == SHEETS and (not entry.isfile() or entry.size > MAX_SHEETS_BYTES):
            raise ValueError('Invalid chord sheets in this backup')
        if omitted(parts):
            continue
        if entry.isfile() and name.startswith('presets/bundles/') and name.endswith('/manifest.json'):
            if entry.size > 8 * 1024**2:
                raise ValueError('Oversized preset manifest')
            manifests[parts[2]] = json.load(archive.extractfile(entry))
        selected.append(entry)
    if 'manifest.json' not in seen or not any(n == 'presets' or n.startswith('presets/') for n in seen):
        raise ValueError('Incomplete library backup')
    # Format 2 ends with its checksums, so a file cut short has none.
    if file_format == 2 and checksums is None:
        raise ValueError('This backup is cut short')
    # A regular file must never be the parent of another retained entry.
    files = {x.name.rstrip('/') for x in selected if x.isfile()}
    for entry in selected:
        if any(str(p) in files for p in PurePosixPath(entry.name).parents):
            raise ValueError('Library file/directory collision')
    return selected, manifests, checksums


def overlay(source, destination):
    """Validate everything first, then stream a root-owned tar with content hashes."""
    source, destination = Path(source), Path(destination)
    if not source.is_file() or source.is_symlink() or destination.exists():
        raise ValueError('Use a regular backup and a new overlay path')
    with tarfile.open(source, 'r:') as archive:
        selected, manifests, checksums = inspect(archive)
        report = {'version': 1, 'private_development_only': True,
                  'backup_sha256': sha(source), 'files': [],
                  'rig_revisions': sorted(manifests),
                  'excluded': sorted(OMIT), 'audio_start_on_boot': False}
        try:
            with destination.open('xb') as raw:
                destination.chmod(0o600)
                with tarfile.open(fileobj=raw, mode='w') as output:
                    def add_bytes(name, data):
                        info = tarfile.TarInfo(name)
                        info.mode, info.size = 0o600, len(data)
                        output.addfile(info, io.BytesIO(data))

                    def check(name, size, digest):
                        if checksums is not None and checksums.get(name) != (size, digest):
                            raise ValueError('This backup is damaged: ' + name)

                    for entry in selected:
                        name = entry.name.rstrip('/')
                        if name == SHEETS:
                            data = archive.extractfile(entry).read()
                            digest = hashlib.sha256(data).hexdigest()
                            check(name, len(data), digest)
                            add_bytes('var/lib/oxidal/media/' + SHEETS, sheet_registry(data))
                            report['files'].append({'path': name, 'bytes': len(data), 'sha256': digest})
                            continue
                        target = tarfile.TarInfo('var/lib/oxidal/' + name)
                        target.mode = 0o700 if entry.isdir() else 0o600
                        target.type = tarfile.DIRTYPE if entry.isdir() else tarfile.REGTYPE
                        target.size = entry.size if entry.isfile() else 0
                        if entry.isdir():
                            output.addfile(target)
                            continue
                        # Hash streaming contents without retaining large NAM/IR files in RAM.
                        stream = archive.extractfile(entry)
                        digest = hashlib.sha256()
                        class Reader:
                            def read(self, size):
                                data = stream.read(size)
                                digest.update(data)
                                return data
                        output.addfile(target, Reader())
                        check(name, entry.size, digest.hexdigest())
                        report['files'].append({'path': name, 'bytes': entry.size, 'sha256': digest.hexdigest()})
                    add_bytes('usr/share/oxidal/development-library.json',
                              (json.dumps(report, indent=2) + '\n').encode())
        except BaseException:
            destination.unlink(missing_ok=True)
            raise
    destination.with_suffix('.json').write_text(json.dumps(report, indent=2) + '\n')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--backup', required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    result = overlay(args.backup, args.output)
    print(json.dumps({'files': len(result['files']), 'bytes': sum(f['bytes'] for f in result['files']),
                      'rigs': len(result['rig_revisions'])}))
