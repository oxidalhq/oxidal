#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

"""Measure built factory sounds on a development Pi. Run by factory-levels.mjs.

Starts a second daemon on its own port with an empty library in a temporary
folder, copies the needed captures from the installed library, saves each
built sound there and measures every scene with the background measurement
worker. The installed library, its levels and the audio device are not
touched. See docs/factory-collection.md.
"""
import argparse
import hashlib
import json
import os
import socket
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--plan', required=True)
parser.add_argument('--bin', default='/opt/oxidal/bin')
parser.add_argument('--output', required=True)
parser.add_argument('--workers', type=int, default=3)
parser.add_argument('--native-defaults')
args = parser.parse_args()
installed = 'http://127.0.0.1:3210/api/v1/'
bin_dir = Path(args.bin)
plan = json.loads(Path(args.plan).read_text())


def call(base, path, data=None, kind='application/json'):
    request = Request(base + path, data=data, headers={'Content-Type': kind})
    try:
        with urlopen(request, timeout=60) as response:
            return response.read()
    except HTTPError as error:
        raise RuntimeError(path + ': ' + error.read().decode()[:400]) from error


def post(base, path, body):
    return json.loads(call(base, path, json.dumps(body).encode()))


def run_batch(builds, references, output):
    with tempfile.TemporaryDirectory(prefix='oxidal-factory-levels-') as folder:
        root = Path(folder)
        (root / 'native').mkdir()
        (root / 'presets').mkdir()
        if args.native_defaults:
            (root / 'presets' / 'native-defaults.json').write_text(
                Path(args.native_defaults).read_text())
        with socket.socket() as port:
            port.bind(('127.0.0.1', 0))
            addr = '127.0.0.1:' + str(port.getsockname()[1])
        isolated = 'http://' + addr + '/api/v1/'
        env = {
            **os.environ,
            'OXIDAL_ADDR': addr,
            'OXIDAL_PRESET_DIR': str(root / 'presets'),
            'OXIDAL_MEDIA_DIR': str(root / 'media'),
            'OXIDAL_MAPPING_PATH': str(root / 'mappings.json'),
            'OXIDAL_UI_DIR': str(root / 'absent'),
            'OXIDAL_BUNDLE_STORE': str(root / 'presets' / 'bundles'),
            'OXIDAL_QUALIFICATION_DATA': str(root / 'native'),
            'OXIDAL_RIG_WORKER': str(bin_dir / 'oxidal-rig-worker'),
            'OXIDAL_MEASURE_UNPACED': '1',
            'LV2_PATH': '/usr/lib/lv2:/usr/local/lib/lv2',
        }
        with (root / 'daemon.log').open('wb') as log:
            daemon = subprocess.Popen([bin_dir / 'oxidald'], cwd=root, env=env, stdout=log, stderr=log)
        try:
            for _ in range(100):
                try:
                    profile = json.loads(call(isolated, 'presets/rigs'))['native_profile']
                    break
                except OSError:
                    if daemon.poll() is not None:
                        raise RuntimeError((root / 'daemon.log').read_text()[-1200:])
                    time.sleep(0.1)
            else:
                raise RuntimeError('The measuring daemon did not start')
            for sha in sorted({sha for build in builds for sha in build['captures']}):
                source = plan['captures'][sha]
                path = ('presets/owned/' + source['preset'] + '/download'
                        if source['kind'] == 'owned' else 'presets/' + source['preset'] + '/original')
                data = call(installed, path)
                assert hashlib.sha256(data).hexdigest() == sha, 'capture changed: ' + sha
                call(isolated, 'presets', data, 'application/octet-stream')
            jobs = []
            for sha in references:
                call(isolated, 'presets', call(installed, 'presets/' + sha + '/original'),
                     'application/octet-stream')
                jobs.append(({'id': sha, 'kind': 'tone3000'}, {'kind': 'tone3000', 'id': sha, 'owned': False}))
            if True:
                def report(row):
                    output.write(json.dumps(row) + '\n')
                    output.flush()

                for build in builds:
                    request = build['request']
                    manifest = json.loads(request['manifest_json'])
                    for instance in manifest['tone3000']['instances']:
                        instance['profile'] = profile
                    request['manifest_json'] = json.dumps(manifest, separators=(',', ':'))
                    try:
                        saved = post(isolated, 'presets/rigs', request)
                    except RuntimeError as error:
                        report({'id': build['id'], 'error': str(error)})
                        continue
                    for scene in build['scenes']:
                        jobs.append((
                            {'id': build['id'], 'scene': scene['name']},
                            {'kind': 'scene', 'revision': saved['revision'], 'scene': scene['id']},
                        ))

                def measure(job):
                    label, target = job
                    stream = json.loads(json.dumps(plan['stream']))
                    stream['levels'] = {'input_trim_db': 0.0, 'output_level_db': 0.0, 'mono': False}
                    stream.pop('venue', None)
                    payload = {'target': target, 'stream': stream,
                               'peak_db': plan['peak_db'], 'seconds': plan['seconds']}
                    try:
                        result = subprocess.run(
                            [bin_dir / 'oxidal-rig-worker', '--measure-tone' if plan.get('tone') else '--measure-loudness-both'],
                            cwd=root, env=env, input=json.dumps(payload) + '\n',
                            capture_output=True, text=True, timeout=180)
                        reply = json.loads(result.stdout) if result.returncode == 0 else {
                            'Err': result.stderr[-300:] or 'worker failed'}
                    except (subprocess.TimeoutExpired, ValueError) as error:
                        reply = {'Err': str(error)[:300]}
                    if 'Ok' in reply:
                        # [stereo, mono fold] in LUFS.
                        if plan.get('tone'):
                            return {**label, **reply['Ok']}
                        return {**label, 'lufs': [round(v, 2) for v in reply['Ok']]}
                    return {**label, 'error': reply.get('Err', 'no reply')}

                with ThreadPoolExecutor(max_workers=args.workers) as pool:
                    for row in pool.map(measure, jobs):
                        report(row)
        finally:
            daemon.terminate()
            try:
                daemon.wait(timeout=5)
            except subprocess.TimeoutExpired:
                daemon.kill()
                daemon.wait()


# A temporary library holds a limited number of presets, so sounds are measured
# in batches that each need at most this many captures.
BATCH_CAPTURES = 90
batches, current, needed = [], [], set()
for build in plan['builds']:
    wanted = needed | set(build['captures'])
    if current and len(wanted) > BATCH_CAPTURES:
        batches.append(current)
        current, wanted = [], set(build['captures'])
    current.append(build)
    needed = wanted
if current:
    batches.append(current)
with Path(args.output).open('w') as output:
    references = plan.get('references', [])
    if references:
        run_batch([], references, output)
    for batch in batches:
        run_batch(batch, [], output)
