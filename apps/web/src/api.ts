// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import Ajv2020 from 'ajv/dist/2020';

import type {
  Contract,
  SwitchLayoutState,
  SwitchLayoutUpdate,
  SwitchPress,
} from './generated/contract';
import schema from './generated/contract.schema.json';
import { DeviceError, deviceError } from './lib/friendlyError';

export type Snapshot = Contract['snapshot'];
export type Action = Contract['command']['action'];
export type MappingFile = Snapshot['mappings'];
const ajv = new Ajv2020({
  allErrors: true,
  strict: true,
  formats: {
    uint: true,
    uint8: true,
    uint16: true,
    uint32: true,
    uint64: true,
    int8: true,
    int32: true,
    double: true,
    float: true,
  },
});
const snapshotValidator = ajv.compile<Snapshot>({
  $defs: schema.$defs,
  $ref: '#/$defs/Snapshot',
});
const capabilitiesValidator = ajv.compile<Contract['capabilities']>({
  $defs: schema.$defs,
  $ref: '#/$defs/Capabilities',
});

/** Validate network payloads before exposing authoritative state to UI components.
 * @see docs/architecture.md
 */
export function parseSnapshot(value: unknown): Snapshot {
  if (!snapshotValidator(value) || value.protocol !== 1)
    throw new Error('Incompatible device state');
  return value;
}

/** Shared native command path; all MIDI and browser edits converge in the daemon.
 * @see docs/architecture.md
 */
export async function sendCommand(
  action: Action,
  revision: number | null,
  session: string,
): Promise<Snapshot> {
  const response = await fetch('/api/v1/commands', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      protocol: 1,
      session,
      request_id: crypto.randomUUID(),
      expected_revision: revision,
      action,
    }),
  });
  const body: unknown = await response.json();
  if (!response.ok)
    throw deviceError(body, response.status, `Device error ${response.status}`);
  return parseSnapshot(body);
}

/** Fetch and validate the versioned device capabilities.
 * @see docs/architecture.md
 */
export async function capabilities() {
  const response = await fetch('/api/v1/health');
  const body: unknown = await response.json();
  if (!response.ok || !capabilitiesValidator(body) || body.protocol !== 1)
    throw new Error('Incompatible device capabilities');
  return body;
}

export type Preset = Contract['preset'];
/** One model block of a saved preset, read from its file. */
export type PresetBlock = Contract['preset_blocks'][number];
const blocksValidator = ajv.compile<PresetBlock[]>({
  $defs: schema.$defs,
  type: 'array',
  items: { $ref: '#/$defs/PresetBlock' },
});
/**
 * The model blocks of every TONE3000 preset inside a saved rig, by SHA-256. A
 * rig carries its own copies, so this works when the library lists none.
 */
export async function rigBlocks(
  revision: string,
): Promise<Map<string, PresetBlock[]>> {
  const body: unknown = await presetResponse(
    await fetch(`/api/v1/presets/rigs/${encodeURIComponent(revision)}/blocks`),
  );
  if (!body || typeof body !== 'object')
    throw new Error('Incompatible rig blocks');
  return new Map(
    Object.entries(body).map(([sha, blocks]) => {
      if (!blocksValidator(blocks)) throw new Error('Incompatible rig blocks');
      return [sha, blocks];
    }),
  );
}
const blocksCache = new Map<string, Promise<PresetBlock[]>>();
/**
 * The model blocks of a saved preset, in signal order and without empty
 * slots, read from its file: no audio starts. A saved file never changes, so
 * each is read once; a failed read is tried again next time.
 */
export function presetBlocks(sha256: string): Promise<PresetBlock[]> {
  let pending = blocksCache.get(sha256);
  if (!pending) {
    const read = async (owned: boolean) => {
      const body = await presetResponse(
        await fetch(
          `/api/v1/presets/${encodeURIComponent(sha256)}/layout${owned ? '?owned=true' : ''}`,
        ),
      );
      if (!blocksValidator(body)) throw new Error('Incompatible preset blocks');
      return body;
    };
    // An Oxidal-built preset is kept apart from imported originals.
    pending = read(false).catch(() => read(true));
    blocksCache.set(sha256, pending);
    pending.catch(() => blocksCache.delete(sha256));
  }
  return pending;
}
const libraryValidator = ajv.compile<Contract['library']>({
  $defs: schema.$defs,
  $ref: '#/$defs/Library',
});
const presetValidator = ajv.compile<Preset>({
  $defs: schema.$defs,
  $ref: '#/$defs/Inspection',
});
/** Reads under way that screens opening together share. */
const reads = new Map<string, { since: number; answer: Promise<unknown> }>();
/** A read this old may have missed a change made elsewhere. */
const SHARED_FOR_MS = 1000;

/** Every request of this file. An edit ends the sharing of earlier reads. */
function fetch(url: string, init?: RequestInit): Promise<Response> {
  const edits = !!init?.method && init.method !== 'GET';
  if (edits) reads.clear();
  const answer = init ? globalThis.fetch(url, init) : globalThis.fetch(url);
  return edits ? answer.finally(() => reads.clear()) : answer;
}

/** One request for screens that ask for the same list at the same moment. */
function sharedRead<T>(url: string, check: (body: unknown) => T): Promise<T> {
  const running = reads.get(url);
  if (running && Date.now() - running.since < SHARED_FOR_MS)
    return running.answer as Promise<T>;
  const answer = (async () => check(await presetResponse(await fetch(url))))();
  const read = { since: Date.now(), answer };
  reads.set(url, read);
  const done = () => {
    if (reads.get(url) === read) reads.delete(url);
  };
  answer.then(done, done);
  return answer;
}

async function presetResponse(response: Response): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok)
    throw deviceError(
      body,
      response.status,
      `The device answered HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''} with no explanation`,
    );
  return body;
}
const switchLayoutValidator = ajv.compile<SwitchLayoutState>({
  $defs: schema.$defs,
  $ref: '#/$defs/SwitchLayoutState',
});
async function switchRequest(
  path: string,
  body?: SwitchLayoutUpdate | SwitchPress | { session: string },
) {
  return presetResponse(
    await fetch(
      path,
      body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : undefined,
    ),
  );
}
export async function presetSwitchLayout(
  path: string,
  update?: SwitchLayoutUpdate,
) {
  const body = await switchRequest(path, update);
  if (!switchLayoutValidator(body))
    throw new Error('Incompatible preset switch layout');
  return body;
}
export async function pressPresetSwitch(path: string, press: SwitchPress) {
  await switchRequest(path + '/action', press);
}
export async function releasePresetSwitches(path: string, session: string) {
  await switchRequest(path + '/release', { session });
}
/** The first schema mismatch in a response, for Details: where and what. */
function schemaProblem(
  errors: { instancePath?: string; message?: string }[] | null | undefined,
): string {
  const first = errors?.[0];
  if (!first) return 'unexpected shape';
  return `${first.instancePath || 'response'} ${first.message ?? 'is invalid'}`;
}
export async function presetLibrary(): Promise<Preset[]> {
  const body = await presetResponse(await fetch('/api/v1/presets'));
  if (!libraryValidator(body)) throw new Error('Incompatible preset library');
  return body.presets;
}
export async function importPreset(
  file: File,
  signal?: AbortSignal,
): Promise<Preset> {
  if (file.size > 32 * 1024 * 1024)
    throw new Error('Preset exceeds the 32 MiB limit');
  const body = await presetResponse(
    await fetch('/api/v1/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
      signal,
    }),
  );
  if (!presetValidator(body)) throw new Error('Incompatible preset response');
  return body;
}

export type NativeSnapshot = Contract['native_editor'];
export type NativeAction = Contract['native_command']['action'];
const nativeValidator = ajv.compile<NativeSnapshot>({
  $defs: schema.$defs,
  $ref: '#/$defs/EditorSnapshot',
});
export async function nativeState(): Promise<NativeSnapshot> {
  const body = await presetResponse(await fetch('/api/v1/native'));
  if (!nativeValidator(body))
    throw new Error('Incompatible native editor state');
  return body;
}
export async function nativeCommand(
  state: NativeSnapshot,
  action: NativeAction,
): Promise<NativeSnapshot> {
  const body = await presetResponse(
    await fetch('/api/v1/native', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: state.session,
        expected_revision: state.revision,
        request_id: crypto.randomUUID(),
        action,
      }),
    }),
  );
  if (!nativeValidator(body))
    throw new Error('Incompatible native editor state');
  return body;
}

export type AudioDevices = Contract['audio_devices'];
export type AudioProbe = Contract['audio_probe'];
const audioDevicesValidator = ajv.compile<AudioDevices>({
  $defs: schema.$defs,
  $ref: '#/$defs/AudioDevices',
});
const audioProbeValidator = ajv.compile<Contract['audio_probe_result']>({
  $defs: schema.$defs,
  $ref: '#/$defs/AudioProbeResult',
});
export async function audioDevices(): Promise<AudioDevices> {
  const body = await presetResponse(await fetch('/api/v1/audio/devices'));
  if (!audioDevicesValidator(body))
    throw new Error('Incompatible audio devices response');
  return body;
}
export async function probeAudio(request: AudioProbe) {
  const body = await presetResponse(
    await fetch('/api/v1/audio/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
  if (!audioProbeValidator(body))
    throw new Error('Incompatible audio probe response');
  return body;
}

export type TestSoundResult = Contract['test_sound_result'];
const testSoundValidator = ajv.compile<TestSoundResult>({
  $defs: schema.$defs,
  $ref: '#/$defs/TestSoundResult',
});
/** Plays a short sound through an interface nothing else is using.
 * @see docs/audio.md
 */
export async function playTestSound(
  endpoint: string,
): Promise<TestSoundResult> {
  const body = await presetResponse(
    await fetch('/api/v1/audio/test-sound', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    }),
  );
  if (!testSoundValidator(body))
    throw new Error('Incompatible test sound response');
  return body;
}

export type SetupProgress = Contract['setup_progress'];
const setupValidator = ajv.compile<SetupProgress>({
  $defs: schema.$defs,
  $ref: '#/$defs/SetupProgress',
});
/** Reads or saves the setup step this device has reached.
 * @see docs/device-service.md
 */
export async function setupProgress(
  next?: SetupProgress,
): Promise<SetupProgress> {
  const body = await presetResponse(
    await fetch(
      '/api/v1/setup',
      next
        ? {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(next),
          }
        : { cache: 'no-store' },
    ),
  );
  if (!setupValidator(body)) throw new Error('Incompatible setup progress');
  return body;
}

export type AudioState = Contract['audio_state'];
export type AudioAction = Contract['audio_command']['action'];
export type StartAudio = NonNullable<AudioState['configured']>;
const audioStateValidator = ajv.compile<AudioState>({
  $defs: schema.$defs,
  $ref: '#/$defs/AudioState',
});
export async function playbackState(): Promise<AudioState> {
  const body = await presetResponse(await fetch('/api/v1/audio'));
  if (!audioStateValidator(body))
    throw new Error('Incompatible playback state');
  return body;
}
export async function playbackCommand(
  state: AudioState,
  action: AudioAction,
): Promise<AudioState> {
  const body = await presetResponse(
    await fetch('/api/v1/audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: state.session,
        expected_revision: state.revision,
        action,
      }),
    }),
  );
  if (!audioStateValidator(body))
    throw new Error('Incompatible playback state');
  return body;
}

export type NetworkState = Contract['network_state'];
export type NetworkCommand = Contract['network_command'];
export type PublicCertificate = Contract['device_certificate'];
const certificateValidator = ajv.compile<PublicCertificate>({
  $defs: schema.$defs,
  $ref: '#/$defs/PublicCertificate',
});
/** Public CA metadata from the authenticated appliance proxy.
 * @see docs/device-service.md
 */
export async function deviceCertificate(): Promise<PublicCertificate> {
  const body = await presetResponse(
    await fetch('/api/v1/device/certificate.json', {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    }),
  );
  if (
    !certificateValidator(body) ||
    body.schema_version !== 1 ||
    !/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(body.fingerprint_sha256) ||
    body.https_download !== '/api/v1/device/certificate' ||
    body.file_name !== 'oxidal-ca.crt' ||
    (body.hotspot_download != null &&
      body.hotspot_download !== '/certificate.crt') ||
    // An ordinary computer uses its own name, not oxidal.local.
    body.server_names.length === 0
  )
    throw new Error('Incompatible device certificate response');
  return body;
}
const networkValidator = ajv.compile<NetworkState>({
  $defs: schema.$defs,
  $ref: '#/$defs/NetworkState',
});
export async function deviceNetwork(
  command?: NetworkCommand,
  signal?: AbortSignal,
): Promise<NetworkState> {
  const body = await presetResponse(
    await fetch(
      '/api/v1/device/network',
      command
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(command),
            signal,
          }
        : { cache: 'no-store', signal },
    ),
  );
  if (
    !networkValidator(body) ||
    (body.capabilities && body.capabilities.schema_version !== 1)
  )
    throw new Error('Incompatible network response');
  return body;
}

const passwordValidator = ajv.compile<Contract['password_reply']>({
  $defs: schema.$defs,
  $ref: '#/$defs/PasswordReply',
});
/** One saved password, read only when the player asks to see it. */
export async function devicePassword(
  request: Contract['password_request'],
): Promise<string> {
  const body = await presetResponse(
    await fetch('/api/v1/device/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
  if (!passwordValidator(body))
    throw new Error('Incompatible password response');
  return body.password;
}

export type StorageState = Contract['storage_state'];
export type StorageRequest = Contract['storage_request'];
const storageValidator = ajv.compile<StorageState>({
  $defs: schema.$defs,
  $ref: '#/$defs/StorageState',
});
async function parseStorage(response: Response): Promise<StorageState> {
  const body = await presetResponse(response);
  if (!storageValidator(body)) throw new Error('Incompatible storage response');
  return body;
}
export async function deviceStorage(): Promise<StorageState> {
  return parseStorage(
    await fetch('/api/v1/device/storage', { cache: 'no-store' }),
  );
}
export async function changeStorage(
  request: StorageRequest,
): Promise<StorageState> {
  return parseStorage(
    await fetch('/api/v1/device/storage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}

export type EffectPacks = Contract['effect_packs'];
const effectPacksValidator = ajv.compile<EffectPacks>({
  $defs: schema.$defs,
  $ref: '#/$defs/PackState',
});
async function parseEffectPacks(response: Response): Promise<EffectPacks> {
  const body = await presetResponse(response);
  if (!effectPacksValidator(body))
    throw new Error('Incompatible effect-pack response');
  return body;
}
export async function effectPacks(): Promise<EffectPacks> {
  return parseEffectPacks(await fetch('/api/v1/packs', { cache: 'no-store' }));
}
export async function changeEffectPack(
  id: string,
  action: 'install' | 'remove',
): Promise<EffectPacks> {
  return parseEffectPacks(
    await fetch(
      `/api/v1/packs/${encodeURIComponent(id)}/${encodeURIComponent(action)}`,
      { method: 'POST' },
    ),
  );
}

export type Monitoring = Contract['monitoring'];
const monitoringValidator = ajv.compile<Monitoring>({
  $defs: schema.$defs,
  $ref: '#/$defs/Monitoring',
});
export async function monitoring(signal?: AbortSignal): Promise<Monitoring> {
  const response = await fetch('/api/v1/monitor', {
    // A caller's signal carries its own deadline. AbortSignal.any() would join
    // the two, but the browsers on e-paper tablets are too old to have it.
    signal: signal ?? AbortSignal.timeout(4000),
    cache: 'no-store',
  });
  const body: unknown = await response.json();
  if (!response.ok || !monitoringValidator(body))
    throw new Error('Monitoring unavailable');
  return body;
}

export type DebugState = Contract['debug_state'];
export type DebugCommand = Contract['debug_command'];
const debugValidator = ajv.compile<DebugState>({
  $defs: schema.$defs,
  $ref: '#/$defs/State',
});
export async function debugCommand(
  command?: DebugCommand,
): Promise<DebugState> {
  const response = await fetch(
    '/api/v1/debug',
    command
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
          signal: AbortSignal.timeout(5000),
        }
      : { cache: 'no-store', signal: AbortSignal.timeout(5000) },
  );
  const body = await presetResponse(response);
  if (!debugValidator(body)) throw new Error('Incompatible debug service');
  return body;
}

export type AssetArtwork = Contract['artwork'][number];
const artworkValidator = ajv.compile<AssetArtwork[]>({
  $defs: schema.$defs,
  type: 'array',
  items: { $ref: '#/$defs/AssetArtwork' },
});
export function artworkPath(
  id: string,
  owned: boolean,
  key?: string,
  model = false,
) {
  if (model)
    return `/api/v1/models/${encodeURIComponent(id)}/artwork${key ? `/${encodeURIComponent(key)}` : ''}`;
  return `/api/v1/presets/${encodeURIComponent(id)}/artwork${key ? `/${encodeURIComponent(key)}` : ''}?owned=${owned}`;
}
export type NamedCaptures = Contract['named_captures'];
export type CapturesCompleted = Contract['captures_completed'];
const namedPath = (id: string, owned: boolean) =>
  `/api/v1/presets/named-captures/${owned ? 'owned' : 'original'}/${encodeURIComponent(id)}`;
/** TONE3000 captures this preset names without holding them. */
export async function namedCaptures(
  id: string,
  owned: boolean,
  signal: AbortSignal,
) {
  const response = await fetch(namedPath(id, owned), { signal });
  const body = await presetResponse(response);
  if (!namedValidator(body)) throw new Error('Incompatible capture list');
  return body;
}
/** Downloads the named captures and saves a complete copy in Mine. */
export async function completeCaptures(
  id: string,
  owned: boolean,
  name: string,
  signal: AbortSignal,
) {
  const response = await fetch(namedPath(id, owned), {
    ...json('POST', { name }),
    signal,
  });
  const body = await presetResponse(response);
  if (!completedValidator(body)) throw new Error('Incompatible reply');
  return body;
}
const namedValidator = ajv.compile<NamedCaptures>({
  $defs: schema.$defs,
  $ref: '#/$defs/NamedCaptures',
});
const completedValidator = ajv.compile<CapturesCompleted>({
  $defs: schema.$defs,
  $ref: '#/$defs/CapturesCompleted',
});
export async function presetArtwork(
  id: string,
  owned: boolean,
  signal: AbortSignal,
  model = false,
) {
  const response = await fetch(artworkPath(id, owned, undefined, model), {
    signal,
  });
  const body: unknown = await response.json();
  if (!response.ok || !artworkValidator(body))
    throw new Error('Artwork is unavailable');
  return body;
}
export async function saveArtwork(
  id: string,
  owned: boolean,
  key: string,
  signal: AbortSignal,
  model = false,
) {
  const response = await fetch(artworkPath(id, owned, key, model), {
    method: 'POST',
    signal,
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    throw deviceError(body, response.status, 'Artwork download failed');
  }
}

export type TerminalState = Contract['terminal_state'];
export type TerminalCommand = Contract['terminal_command'];
const terminalValidator = ajv.compile<TerminalState>({
  $defs: schema.$defs,
  $ref: '#/$defs/TerminalState',
});
export async function terminalCommand(
  command: TerminalCommand,
  mode: 'unprivileged' | 'admin' = 'unprivileged',
): Promise<TerminalState> {
  const response = await fetch(`/api/v1/terminal/${mode}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  const body = await presetResponse(response);
  if (!terminalValidator(body))
    throw new Error('Incompatible terminal service');
  return body;
}

export type AccountState = Contract['account_state'];
export type AccountAction = Contract['account_command']['action'];
const accountValidator = ajv.compile<AccountState>({
  $defs: schema.$defs,
  $ref: '#/$defs/AccountState',
});
export async function tone3000Account(command?: {
  state: AccountState;
  action: AccountAction;
}): Promise<AccountState> {
  const body = await presetResponse(
    await fetch(
      '/api/v1/account/tone3000',
      command
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              session: command.state.session,
              expected_revision: command.state.revision,
              action: command.action,
            }),
          }
        : undefined,
    ),
  );
  if (!accountValidator(body)) throw new Error('Incompatible account response');
  return body;
}

export type TonePage = Contract['tone_page'];
export type ModelPage = Contract['model_page'];
export type ToneQuery = Contract['tone_query'];
const tonesValidator = ajv.compile<TonePage>({
  $defs: schema.$defs,
  $ref: '#/$defs/Page',
});
const modelsValidator = ajv.compile<ModelPage>({
  $defs: schema.$defs,
  $ref: '#/$defs/Page2',
});
const stagedValidator = ajv.compile<Contract['staged_model']>({
  $defs: schema.$defs,
  $ref: '#/$defs/StagedModel',
});
export async function tone3000Tones(
  query: ToneQuery,
  signal: AbortSignal,
): Promise<TonePage> {
  const params = new URLSearchParams({
    collection: query.collection ?? 'latest',
    page: String(query.page ?? 1),
    query: query.query ?? '',
  });
  if (query.gear) params.set('gear', query.gear);
  const body = await presetResponse(
    await fetch(`/api/v1/tone3000/tones?${params}`, {
      signal,
      cache: 'no-store',
    }),
  );
  if (!tonesValidator(body)) throw new Error('Incompatible tone catalog');
  return body;
}
/** Signed-in account's public profile. @see docs/tone3000-account.md */
export async function tone3000Profile(signal: AbortSignal): Promise<string> {
  const profile = await presetResponse(
    await fetch('/api/v1/tone3000/profile', { signal, cache: 'no-store' }),
  );
  if (
    !profile ||
    typeof profile !== 'object' ||
    !('username' in profile) ||
    typeof profile.username !== 'string'
  )
    throw new Error('Invalid TONE3000 profile');
  return profile.username;
}
export async function tone3000Tone(
  id: number,
  signal: AbortSignal,
): Promise<TonePage['data'][number]> {
  const body = await presetResponse(
    await fetch(`/api/v1/tone3000/tones/${id}`, { signal, cache: 'no-store' }),
  );
  const validate = ajv.compile<TonePage['data'][number]>({
    $defs: schema.$defs,
    $ref: '#/$defs/Tone',
  });
  if (!validate(body))
    throw new Error(
      `Incompatible TONE3000 tone details (${schemaProblem(validate.errors)})`,
    );
  return body;
}
export async function tone3000Models(
  tone: number,
  page: number,
  signal: AbortSignal,
  format: 'nam' | 'ir' = 'nam',
): Promise<ModelPage> {
  const params = new URLSearchParams({
    tone_id: String(tone),
    page: String(page),
    architecture: format === 'nam' ? '2' : 'any',
  });
  const body = await presetResponse(
    await fetch(`/api/v1/tone3000/models?${params}`, {
      signal,
      cache: 'no-store',
    }),
  );
  if (!modelsValidator(body))
    throw new Error(
      `Incompatible model catalog (${schemaProblem(modelsValidator.errors)})`,
    );
  return body;
}
export async function stageTone3000(
  tone: number,
  model: number,
  signal: AbortSignal,
) {
  const body = await presetResponse(
    await fetch('/api/v1/tone3000/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tone_id: tone, model_id: model }),
      signal,
    }),
  );
  if (
    !stagedValidator(body) ||
    body.tone_id !== tone ||
    body.model_id !== model
  )
    throw new Error('Downloaded model identity differs');
  return body;
}

export type ModelDownloadProgress = Contract['model_download_progress'];
const modelDownloadProgressValidator = ajv.compile<ModelDownloadProgress>({
  $defs: schema.$defs,
  $ref: '#/$defs/ModelDownloadProgress',
});
/** Current device-side TONE3000 transfer, polled while a capture is downloading. */
export async function modelDownloadProgress(
  signal?: AbortSignal,
): Promise<ModelDownloadProgress | null> {
  const response = await fetch('/api/v1/tone3000/download-progress', {
    signal,
    cache: 'no-store',
  });
  if (response.status === 404 || response.status === 405) return null;
  const body: unknown = await response.json();
  if (!response.ok || !modelDownloadProgressValidator(body))
    throw new Error('Download progress is unavailable');
  return body;
}

export type VoiceReady = Contract['voice_ready'];
const voiceReadyValidator = ajv.compile<VoiceReady>({
  $defs: schema.$defs,
  $ref: '#/$defs/VoiceReady',
});
const voiceListValidator = ajv.compile<Contract['voice_list']>({
  $defs: schema.$defs,
  $ref: '#/$defs/VoiceList',
});
/** Download one capture the player asked for and make it a usable native preset.
 * Asking again for a capture already on the device reuses it. */
export async function downloadVoice(
  tone: number,
  model: number,
  name: string,
  signal?: AbortSignal,
): Promise<VoiceReady> {
  const response = await fetch('/api/v1/tone3000/voice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tone_id: tone, model_id: model, name }),
    signal,
  });
  // An older device has no such endpoint; say so instead of a bare failure.
  if (response.status === 404 || response.status === 405)
    throw new Error(
      'This device needs a software update to download captures.',
    );
  const body = await presetResponse(response);
  if (
    !voiceReadyValidator(body) ||
    body.capture.tone_id !== tone ||
    body.capture.model_id !== model
  )
    throw new Error('Downloaded capture identity differs');
  return body;
}
/** Captures already downloaded to this device. */
/** Captures made for Oxidal sounds, and TONE3000 models already downloaded
 * (for example in Tones and IRs) that can become one without a download. */
export async function voiceCaptures(
  signal?: AbortSignal,
): Promise<Contract['voice_list']> {
  const body = await presetResponse(
    await fetch('/api/v1/tone3000/voice', { signal, cache: 'no-store' }),
  );
  if (!voiceListValidator(body)) throw new Error('Incompatible capture list');
  return body;
}

export type GraphAudioState = Contract['graph_audio_state'];
export type GraphAudioAction = Contract['graph_audio_command']['action'];
export type GraphSettings = NonNullable<GraphAudioState['configured']>;
export type Lv2Plugin = Contract['lv2_catalog']['plugins'][number];
export type SavedGraph = Contract['graph_presets'][number];
const graphStateValidator = ajv.compile<GraphAudioState>({
  $defs: schema.$defs,
  $ref: '#/$defs/GraphAudioState',
});
const graphLibraryValidator = ajv.compile<Contract['graph_presets']>({
  $defs: schema.$defs,
  type: 'array',
  items: { $ref: '#/$defs/SavedGraph' },
});
const lv2CatalogValidator = ajv.compile<Contract['lv2_catalog']>({
  $defs: schema.$defs,
  $ref: '#/$defs/PluginCatalog',
});
export async function graphAudioState(): Promise<GraphAudioState> {
  const body = await presetResponse(
    await fetch('/api/v1/graph-audio', { cache: 'no-store' }),
  );
  if (!graphStateValidator(body)) throw new Error('Incompatible graph state');
  return body;
}
export async function graphAudioCommand(
  state: GraphAudioState,
  action: GraphAudioAction,
): Promise<GraphAudioState> {
  const body = await presetResponse(
    await fetch('/api/v1/graph-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: state.session,
        expected_revision: state.revision,
        action,
      }),
    }),
  );
  if (!graphStateValidator(body)) throw new Error('Incompatible graph state');
  return body;
}
export async function graphLibrary(): Promise<SavedGraph[]> {
  const body = await presetResponse(await fetch('/api/v1/presets/graphs'));
  if (!graphLibraryValidator(body))
    throw new Error('Incompatible graph library');
  return body;
}
/** One scan at a time: callers asking together share the same answer. */
const lv2Scans = new Map<number, Promise<Lv2Plugin[]>>();
export function installedLv2(sampleRate: number): Promise<Lv2Plugin[]> {
  const pending = lv2Scans.get(sampleRate);
  if (pending) return pending;
  const scan = (async () => {
    const body = await presetResponse(
      await fetch(`/api/v1/plugins/lv2?sample_rate=${sampleRate}`),
    );
    if (!lv2CatalogValidator(body) || body.sample_rate !== sampleRate)
      throw new Error('Incompatible effects catalog');
    return body.plugins;
  })().finally(() => lv2Scans.delete(sampleRate));
  lv2Scans.set(sampleRate, scan);
  return scan;
}

export type RigAudioState = Contract['rig_audio_state'];
export type RigAudioAction = Contract['rig_audio_command']['action'];
export type RigControl = NonNullable<
  RigAudioState['control']
>['controls'][number];
export type RigDocument = Contract['rig_document'];
export type RigPage = Contract['rig_library'];
const rigStateValidator = ajv.compile<RigAudioState>({
  $defs: schema.$defs,
  $ref: '#/$defs/RigAudioState',
});
const rigDocumentValidator = ajv.compile<RigDocument>({
  $defs: schema.$defs,
  $ref: '#/$defs/RigDocument',
});
const rigPageValidator = ajv.compile<RigPage>({
  $defs: schema.$defs,
  $ref: '#/$defs/RigPage',
});
export async function rigAudioState(
  signal?: AbortSignal,
): Promise<RigAudioState> {
  const body = await presetResponse(
    await fetch('/api/v1/rig-audio', { signal }),
  );
  if (!rigStateValidator(body)) throw new Error('Incompatible rig state');
  return body;
}
/** The device validates and starts the working rig against the native snapshot cursor. */
export async function startOxidalWorkingRig(
  state: AudioState,
  revision: string,
): Promise<RigAudioState> {
  const body = await presetResponse(
    await fetch('/api/v1/audio/working-rig', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: state.session,
        expected_revision: state.revision,
        revision,
      }),
    }),
  );
  if (!rigStateValidator(body))
    throw new Error('Incompatible working rig state');
  return body;
}
export async function rigAudioCommand(
  state: RigAudioState,
  action: RigAudioAction,
): Promise<RigAudioState> {
  const body = await presetResponse(
    await fetch('/api/v1/rig-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session: state.session,
        expected_revision: state.revision,
        action,
      }),
    }),
  );
  if (!rigStateValidator(body)) throw new Error('Incompatible rig state');
  return body;
}
export async function rigDocument(revision: string): Promise<RigDocument> {
  const body = await presetResponse(
    await fetch(`/api/v1/presets/rigs/${encodeURIComponent(revision)}`),
  );
  if (!rigDocumentValidator(body)) throw new Error('Incompatible rig document');
  return body;
}
export type RigSleepPlan = Contract['rig_sleep_plan'];
const sleepPlanValidator = ajv.compile<RigSleepPlan>({
  $defs: schema.$defs,
  $ref: '#/$defs/RigSleepPlan',
});
export async function rigSleepPlan(revision: string): Promise<RigSleepPlan> {
  const body = await presetResponse(
    await fetch(
      `/api/v1/presets/rigs/${encodeURIComponent(revision)}/sleep-plan`,
    ),
  );
  if (!sleepPlanValidator(body)) throw new Error('Incompatible branch plan');
  return body;
}
/** The first 20 rigs, or up to 500 of those `after` one in a single answer. */
export function rigLibrary(after?: string): Promise<RigPage> {
  const rest = after ? `?after=${encodeURIComponent(after)}&limit=500` : '';
  return sharedRead(`/api/v1/presets/rigs${rest}`, (body) => {
    if (!rigPageValidator(body)) throw new Error('Incompatible rig library');
    return body;
  });
}

const blockSettingsValidator = ajv.compile<Contract['block_settings']>({
  $defs: schema.$defs,
  $ref: '#/$defs/BlockSettingsLibrary',
});
export async function blockSettings(
  command?: Contract['block_settings_command'],
) {
  const response = await fetch(
    '/api/v1/presets/block-settings',
    command && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
  const body = await presetResponse(response);
  if (!blockSettingsValidator(body))
    throw new Error('Incompatible block settings library');
  return body;
}

/** Releases an offline editor file once its containing draft closes. */
export async function releaseNativeDraft(id: string) {
  const response = await fetch(`/api/v1/native/drafts/${id}`, {
    method: 'DELETE',
    keepalive: true,
  });
  if (!response.ok) await presetResponse(response);
}

export async function publishRig(
  request: Contract['rig_publish'],
  signal?: AbortSignal,
): Promise<RigDocument> {
  const body = JSON.stringify(request);
  const retryAfter = [250, 500, 1000];
  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = await presetResponse(
        await fetch('/api/v1/presets/rigs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal,
        }),
      );
      if (!rigDocumentValidator(result))
        throw new Error('Incompatible saved rig');
      return result;
    } catch (cause) {
      const wait = retryAfter[attempt];
      // This reply precedes publication. Retry the same request after the read
      // releases the Library, without retrying conflicts or unknown outcomes.
      if (
        wait === undefined ||
        !(cause instanceof DeviceError) ||
        cause.status !== 409 ||
        cause.code !== 'busy' ||
        cause.message !== 'Preset library operation already in progress'
      )
        throw cause;
      await new Promise((resolve) => setTimeout(resolve, wait));
      signal?.throwIfAborted();
    }
  }
}

export async function publishCaptureRig(
  request: Contract['capture_rig_request'],
  signal: AbortSignal,
) {
  const body = await presetResponse(
    await fetch('/api/v1/presets/rigs/from-captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    }),
  );
  if (!rigDocumentValidator(body)) throw new Error('Incompatible saved rig');
  return body;
}

const rigSourcesValidator = ajv.compile<Contract['rig_native_sources']>({
  $defs: schema.$defs,
  type: 'array',
  items: { $ref: '#/$defs/RigNativeSource' },
});
export async function rigNativeSources(signal?: AbortSignal) {
  const body = await presetResponse(
    await fetch('/api/v1/presets/rig-sources', { signal }),
  );
  if (!rigSourcesValidator(body)) throw new Error('Incompatible tone library');
  return body;
}

export type MidiDevices = Contract['midi_devices'];
const midiDevicesValidator = ajv.compile<MidiDevices>({
  $defs: schema.$defs,
  $ref: '#/$defs/Devices',
});
export async function midiDevices(): Promise<MidiDevices> {
  const body = await presetResponse(await fetch('/api/v1/midi/devices'));
  if (!midiDevicesValidator(body))
    throw new Error('Incompatible MIDI device list');
  return body;
}

export type MidiMap = Contract['midi_map'];
const midiMapValidator = ajv.compile<MidiMap>({
  $defs: schema.$defs,
  $ref: '#/$defs/MidiMap',
});
export async function midiMap(): Promise<MidiMap> {
  const body = await presetResponse(await fetch('/api/v1/midi/map'));
  if (!midiMapValidator(body)) throw new Error('Incompatible MIDI map');
  return body;
}
export type MidiMapUpdate = Contract['midi_map_update'];
export async function updateMidiMap(update: MidiMapUpdate): Promise<MidiMap> {
  const body = await presetResponse(
    await fetch('/api/v1/midi/map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(update),
    }),
  );
  if (!midiMapValidator(body)) throw new Error('Incompatible MIDI map');
  return body;
}
export async function applyMidiTemplate(
  request: Contract['midi_template_apply'],
): Promise<MidiMap> {
  const body = await presetResponse(
    await fetch('/api/v1/midi/template', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
  if (!midiMapValidator(body)) throw new Error('Incompatible MIDI map');
  return body;
}
export async function testMidi(request: Contract['midi_test']): Promise<void> {
  const response = await fetch('/api/v1/midi/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) await presetResponse(response);
}

export type MidiAction = Contract['midi_action'];
const midiActionValidator = ajv.compile<MidiAction>({
  $defs: schema.$defs,
  $ref: '#/$defs/MidiAction',
});
/** The newest device-wide MIDI action (Program recall, navigation, mute or tuner). */
export async function midiAction(): Promise<MidiAction> {
  const body = await presetResponse(await fetch('/api/v1/midi/action'));
  return parseMidiAction(body);
}
export function parseMidiAction(body: unknown): MidiAction {
  if (!midiActionValidator(body)) throw new Error('Incompatible MIDI action');
  return body;
}
export type MidiPosition = Contract['midi_position'];
const midiPositionValidator = ajv.compile<MidiPosition>({
  $defs: schema.$defs,
  $ref: '#/$defs/MidiPosition',
});
/** The playing preset's place in the Mine set-list and its neighbours' readiness. */
export async function midiPosition(): Promise<MidiPosition> {
  const body = await presetResponse(await fetch('/api/v1/midi/position'));
  if (!midiPositionValidator(body))
    throw new Error('Incompatible set-list position');
  return body;
}
/** Flips the output mute exactly as the footswitch does. */
export async function muteMidi(): Promise<void> {
  const response = await fetch('/api/v1/midi/mute', { method: 'POST' });
  if (!response.ok) await presetResponse(response);
}
/** Toggle the running worker’s temporary instrument boost. */
export async function boostMidi(): Promise<void> {
  const response = await fetch('/api/v1/midi/boost', { method: 'POST' });
  if (!response.ok) await presetResponse(response);
}
/** Moves one preset through the Mine set-list, exactly as a footswitch does. */
export async function navigateMidi(
  direction: Contract['midi_navigate']['direction'],
): Promise<void> {
  const response = await fetch('/api/v1/midi/navigate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ direction }),
  });
  if (!response.ok) await presetResponse(response);
}

/** Passive learning: input is recorded but its mappings do not run. */
export async function learnMidi(on: boolean): Promise<void> {
  const request: Contract['midi_learn'] = { on };
  const response = await fetch('/api/v1/midi/learn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) await presetResponse(response);
}

export type NativeDefaults = Contract['native_defaults'];
const nativeDefaultsValidator = ajv.compile<NativeDefaults>({
  $defs: schema.$defs,
  $ref: '#/$defs/NativeDefaults',
});
export async function nativeDefaults(
  update?: Contract['native_defaults_update'],
): Promise<NativeDefaults> {
  const body = await presetResponse(
    await fetch(
      '/api/v1/native/defaults',
      update
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(update),
          }
        : undefined,
    ),
  );
  if (!nativeDefaultsValidator(body))
    throw new Error('Incompatible native defaults');
  return body;
}

export type CaptureEngine = Contract['capture_engine'];
const captureEngineValidator = ajv.compile<CaptureEngine>({
  $defs: schema.$defs,
  $ref: '#/$defs/CaptureEngine',
});
/** Which engine runs A2 captures in the installed native adapter. Display only. */
export async function captureEngine(): Promise<CaptureEngine> {
  const body = await presetResponse(await fetch('/api/v1/native/engine'));
  if (!captureEngineValidator(body))
    throw new Error('Incompatible capture engine report');
  return body;
}

export type Transpose = Contract['transpose'];
const validTranspose = ajv.compile<Transpose>({
  $defs: schema.$defs,
  $ref: '#/$defs/Transpose',
});

export async function transpose(
  update?: Transpose,
  signal?: AbortSignal,
): Promise<Transpose> {
  const value = await presetResponse(
    await fetch(
      '/api/v1/transpose',
      update
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(update),
            signal,
          }
        : { signal },
    ),
  );
  if (!validTranspose(value))
    throw new Error('Incompatible transpose settings');
  return value;
}

export type UnitLevels = Contract['unit_levels'];
const unitLevelsValidator = ajv.compile<UnitLevels>({
  $defs: schema.$defs,
  $ref: '#/$defs/HostLevels',
});
/** Unit-wide input trim and master level; null when the daemon predates them. */
export async function unitLevels(
  update?: UnitLevels,
  signal?: AbortSignal,
): Promise<UnitLevels | null> {
  const response = await fetch(
    '/api/v1/levels',
    update
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
          signal,
        }
      : { signal },
  );
  if (response.status === 404) return null;
  const body = await presetResponse(response);
  if (!unitLevelsValidator(body)) throw new Error('Incompatible levels');
  return body;
}

export type GuitarProfiles = Contract['guitars'];
const guitarsValidator = ajv.compile<GuitarProfiles>({
  $defs: schema.$defs,
  $ref: '#/$defs/Guitars',
});
/** Unit-wide guitar profiles; saving applies the active guitar's input trim. */
export async function guitarProfiles(
  update?: GuitarProfiles,
  signal?: AbortSignal,
): Promise<GuitarProfiles | null> {
  const response = await fetch(
    '/api/v1/guitars',
    update
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
          signal,
        }
      : { signal },
  );
  if (response.status === 404) return null;
  const body = await presetResponse(response);
  if (!guitarsValidator(body)) throw new Error('Incompatible guitar profiles');
  return body;
}

export type AssistantsState = Contract['assistants'];
export type AssistantsCommand = Contract['assistants_command'];
const assistantsValidator = ajv.compile<AssistantsState>({
  $defs: schema.$defs,
  $ref: '#/$defs/AssistantsState',
});
/** Programs such as Claude Code that may use this device, and their switch. */
export async function assistants(
  command?: AssistantsCommand,
): Promise<AssistantsState> {
  const body = await presetResponse(
    await fetch(
      '/api/v1/assistants',
      command && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
      },
    ),
  );
  if (!assistantsValidator(body)) throw new Error('Incompatible assistants');
  return body;
}

export type TunerState = Contract['tuner_state'];
export type TunerUpdate = Contract['tuner_update'];
const tunerValidator = ajv.compile<TunerState>({
  $defs: schema.$defs,
  $ref: '#/$defs/TunerState',
});
/** Oxidal's input tuner; an update starts or stops it. Null on older units. */
export async function tuner(
  update?: TunerUpdate,
  signal?: AbortSignal,
): Promise<TunerState | null> {
  const response = await fetch(
    '/api/v1/tuner',
    update
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
          signal,
        }
      : { signal },
  );
  if (response.status === 404) return null;
  const body = await presetResponse(response);
  if (!tunerValidator(body)) throw new Error('Incompatible tuner state');
  return body;
}

export type BoostState = Contract['boosts'];
const boostsValidator = ajv.compile<BoostState>({
  $defs: schema.$defs,
  $ref: '#/$defs/BoostState',
});
/** Preset and scene boosts; setting one applies it at once if it is playing. */
export async function boosts(
  update?: Contract['boost_update'],
  signal?: AbortSignal,
): Promise<BoostState | null> {
  const response = await fetch(
    '/api/v1/boosts',
    update
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
          signal,
        }
      : { signal },
  );
  if (response.status === 404) return null;
  const body = await presetResponse(response);
  if (!boostsValidator(body)) throw new Error('Incompatible boosts');
  return body;
}

const morphValidator = ajv.compile<Contract['morph_profiles']>({
  $defs: schema.$defs,
  type: 'array',
  items: { $ref: '#/$defs/MorphProfile' },
});
/** @see docs/morph.md */
export async function morphProfiles(
  update?: Contract['morph_update'],
  signal?: AbortSignal,
) {
  const body = await presetResponse(
    await fetch(
      '/api/v1/morph',
      update
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(update),
            signal,
          }
        : { signal },
    ),
  );
  if (!morphValidator(body)) throw new Error('Incompatible Morph settings');
  return body;
}

export type SceneBlends = Contract['scene_blends'];
const blendsValidator = ajv.compile<SceneBlends>({
  $defs: schema.$defs,
  $ref: '#/$defs/Blends',
});
/** How presets with scenes change scene: trails, or a blend of N ms. */
export async function sceneBlends(
  update?: Contract['scene_blend_update'],
  signal?: AbortSignal,
): Promise<SceneBlends | null> {
  const response = await fetch(
    '/api/v1/scene-blends',
    update
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
          signal,
        }
      : { signal },
  );
  if (response.status === 404) return null;
  const body = await presetResponse(response);
  if (!blendsValidator(body)) throw new Error('Incompatible scene blends');
  return body;
}

export type SharedSceneDraft = Contract['scene_draft'];
const sceneDraftValidator = ajv.compile<SharedSceneDraft>({
  $defs: schema.$defs,
  $ref: '#/$defs/SceneDraftState',
});
/**
 * The unsaved scene draft the device holds for every browser (7.7): read it,
 * or replace it (null clears it). Older daemons without one return null.
 */
export async function sceneDraft(
  update?: Contract['scene_draft_update'],
  signal?: AbortSignal,
): Promise<SharedSceneDraft | null> {
  const response = await fetch(
    '/api/v1/scene-draft',
    update
      ? {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update),
          signal,
        }
      : { signal },
  );
  if (response.status === 404 || response.status === 405) return null;
  const body = await presetResponse(response);
  if (!sceneDraftValidator(body)) throw new Error('Incompatible scene draft');
  return body;
}

export type BankLoading = Contract['bank_loading'];
const bankLoadingValidator = ajv.compile<BankLoading>({
  $defs: schema.$defs,
  $ref: '#/$defs/BankLoading',
});
/** @see docs/gapless-audio.md#loading-progress */
export function parseBankLoading(value: unknown): BankLoading {
  if (!bankLoadingValidator(value)) throw new Error('Incompatible bank status');
  return value;
}

export type CalibrationState = Contract['calibration'];
export type CalibrationCoverage = Contract['calibration_coverage'];
const calibrationValidator = ajv.compile<CalibrationState>({
  $defs: schema.$defs,
  $ref: '#/$defs/CalibrationState',
});
/** Even out all: state, or a run / run_all / cancel / reset command. */
export type CompareCursor = Pick<
  NonNullable<RigAudioState['control']>,
  'session' | 'revision' | 'source_revision'
>;
/** One live mixed-rig reading, never stored or applied. @see docs/audio.md#even-out */
export async function previewLevel({
  session,
  revision,
  source_revision,
}: CompareCursor) {
  const response = await fetch('/api/v1/calibration/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session, revision, source_revision }),
  });
  const value: unknown = await presetResponse(response);
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error('No loudness reading available.');
  return value;
}
const pathsValidator = ajv.compile<Contract['path_readings']>({
  $defs: schema.$defs,
  ...schema.properties.path_readings,
});
/** What each path of a split brings to its merge. It plays in the background
 * and changes nothing. @see docs/interface.md */
export async function comparePaths(
  request: Contract['paths_request'],
  signal: AbortSignal,
) {
  const value: unknown = await presetResponse(
    await fetch('/api/v1/calibration/paths', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    }),
  );
  if (!pathsValidator(value)) throw new Error('No path reading available.');
  return value;
}
const performanceValidator = ajv.compile<Contract['performance_result']>({
  $defs: schema.$defs,
  ...schema.properties.performance_result,
});

/** The device reconstructs the proposed settings from the saved revision. */
export async function screenPerformance(
  request: Contract['performance_screen'],
  signal: AbortSignal,
) {
  const body = await presetResponse(
    await fetch('/api/v1/calibration/performance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    }),
  );
  if (!performanceValidator(body) || body.candidate !== request.candidate)
    throw new Error('The device returned an incompatible performance result.');
  return body;
}

export async function compareRig(cursor: CompareCursor, signal: AbortSignal) {
  const response = await fetch('/api/v1/calibration/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cursor),
    signal,
  });
  if (!response.ok) await presetResponse(response);
  if (
    !response.ok ||
    !response.headers
      .get('content-type')
      ?.startsWith('application/octet-stream')
  )
    throw new Error('Comparison unavailable');
  return response.arrayBuffer();
}

export async function calibration(
  action?: Contract['calibration_command']['action'],
  signal?: AbortSignal,
): Promise<CalibrationState | null> {
  const response = await fetch(
    '/api/v1/calibration',
    action
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
          signal,
        }
      : { signal },
  );
  if (response.status === 404) return null;
  const body = await presetResponse(response);
  if (!calibrationValidator(body)) throw new Error('Incompatible calibration');
  return body;
}

const calibrationCoverageValidator = ajv.compile<CalibrationCoverage>({
  $defs: schema.$defs,
  $ref: '#/$defs/CalibrationCoverage',
});
/** Current preset/scene coverage, scanned on demand rather than on the audio poll. */
export async function calibrationCoverage(
  signal?: AbortSignal,
): Promise<CalibrationCoverage | null> {
  const response = await fetch('/api/v1/calibration/coverage', { signal });
  if (response.status === 404) return null;
  const body = await presetResponse(response);
  if (!calibrationCoverageValidator(body))
    throw new Error('Incompatible calibration coverage');
  return body;
}

export type LocalModel = Contract['local_model'];
export type LocalModelPage = Contract['local_model_page'];
const localModelValidator = ajv.compile<LocalModel>({
  $defs: schema.$defs,
  $ref: '#/$defs/LocalModel',
});
const localModelsValidator = ajv.compile<LocalModelPage>({
  $defs: schema.$defs,
  $ref: '#/$defs/LocalModelPage',
});
/** A tone's picture, fetched once through the unit and kept there. */
export const toneImage = (id: number, n = 0) =>
  `/api/v1/tone3000/tones/${id}/image${n ? `?n=${n}` : ''}`;
/** The smaller copy for a block on the Rig map. */
export const toneCardImage = (id: number) => `${toneImage(id)}?small=true`;
export async function localModels(
  after: string | null,
  signal: AbortSignal,
  all = false,
  filter?: {
    format: 'nam' | 'ir';
    query: string;
    /** Only files directly in this folder; `''` is the top level. */
    folder?: string | null;
    /** Only tones of this gear type, such as amp, amp-cab or pedal. */
    gear?: string | null;
  },
): Promise<LocalModelPage> {
  const params = new URLSearchParams();
  if (after) params.set('after', after);
  if (all) params.set('all', 'true');
  if (filter) {
    params.set('format', filter.format);
    if (filter.query.trim()) params.set('query', filter.query.trim());
    if (filter.folder != null) params.set('folder', filter.folder);
    if (filter.gear) params.set('gear', filter.gear);
  }
  const query = params.size ? `?${params}` : '';
  const body = await presetResponse(
    await fetch(`/api/v1/models/local${query}`, { signal, cache: 'no-store' }),
  );
  if (!localModelsValidator(body))
    throw new Error('Incompatible local model library');
  return body;
}
export type ModelFolderList = Contract['model_folder_list'];
export type ModelFolderEdit = Contract['model_folder_edit'];
const modelFoldersValidator = ajv.compile<ModelFolderList>({
  $defs: schema.$defs,
  $ref: '#/$defs/ModelFolderList',
});
const folderQuery = (format?: 'nam' | 'ir') =>
  `/api/v1/models/local/folders?${new URLSearchParams({ ...(format ? { format } : {}), all: 'true' })}`;
/** The player's folders for one kind of file, with how many each holds. */
export async function modelFolders(
  format?: 'nam' | 'ir',
  signal?: AbortSignal,
): Promise<ModelFolderList> {
  const body = await presetResponse(
    await fetch(folderQuery(format), { signal, cache: 'no-store' }),
  );
  if (!modelFoldersValidator(body))
    throw new Error('Incompatible model folders');
  return body;
}
/** Creates, renames, deletes or fills a folder; files keep their identity. */
export async function editModelFolders(
  edit: ModelFolderEdit,
  format?: 'nam' | 'ir',
): Promise<ModelFolderList> {
  const body = await presetResponse(
    await fetch(folderQuery(format), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(edit),
    }),
  );
  if (!modelFoldersValidator(body))
    throw new Error('Incompatible model folders');
  return body;
}
export async function uploadLocalModel(
  file: File,
  signal: AbortSignal,
): Promise<LocalModel> {
  if (file.size === 0 || file.size > 32 * 1024 * 1024)
    throw new Error('Choose a file up to 32 MiB.');
  const params = new URLSearchParams({ name: file.name });
  const folder = file.webkitRelativePath?.split('/').slice(0, -1).join('/');
  if (folder) params.set('folder', folder);
  const body = await presetResponse(
    await fetch(`/api/v1/models/local?${params}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
      signal,
    }),
  );
  if (!localModelValidator(body))
    throw new Error('Incompatible local model receipt');
  return body;
}

export async function stageLocalCollection(
  assets: string[],
  signal: AbortSignal,
): Promise<LocalModel> {
  const body = await presetResponse(
    await fetch('/api/v1/models/local/collection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assets }),
      signal,
    }),
  );
  if (!localModelValidator(body))
    throw new Error('Incompatible local collection receipt');
  return body;
}

export type LibraryCatalog = Contract['library_catalog'];
export type LibraryUpdate = Contract['library_update'];
const catalogValidator = ajv.compile<LibraryCatalog>({
  $defs: schema.$defs,
  $ref: '#/$defs/LibraryCatalog',
});
export async function libraryCatalog(
  update?: LibraryUpdate,
): Promise<LibraryCatalog> {
  const url = '/api/v1/presets/catalog';
  const checked = (body: unknown) => {
    if (!catalogValidator(body))
      throw new Error('Incompatible library catalog');
    return body;
  };
  return update
    ? checked(await presetResponse(await fetch(url, json('POST', update))))
    : sharedRead(url, checked);
}

type RehearsalReport = Contract['rehearsal'];
const rehearsalValidator = ajv.compile<RehearsalReport>({
  $defs: schema.$defs,
  $ref: '#/$defs/RehearsalReport',
});
export async function rehearsalReport(): Promise<RehearsalReport> {
  const body = await presetResponse(
    await fetch('/api/v1/presets/set-list/rehearsal'),
  );
  if (!rehearsalValidator(body))
    throw new Error('Incompatible rehearsal report');
  return body;
}

export type SetOrder = Contract['set_order'];
export type OccurrenceEdit = Contract['occurrence_edit'];
const setOrderValidator = ajv.compile<SetOrder>({
  $defs: schema.$defs,
  $ref: '#/$defs/SetOrder',
});
/** Sent on `window` after an edit to the set list, so every view of it reloads. */
export const SET_LIST_CHANGED = 'oxidal:set-list-changed';
export async function setOrder(edit?: OccurrenceEdit): Promise<SetOrder> {
  const body = await presetResponse(
    await fetch(
      '/api/v1/presets/set-list',
      edit ? json('POST', edit) : undefined,
    ),
  );
  if (!setOrderValidator(body)) throw new Error('Incompatible set list');
  if (edit) window.dispatchEvent(new Event(SET_LIST_CHANGED));
  return body;
}
export async function recallOccurrence(
  id: string,
  revision: string,
  /** The player agreed to lose the playing preset's unsaved edits. */
  discardEdits = false,
): Promise<void> {
  const response = await fetch(
    `/api/v1/presets/set-list/${encodeURIComponent(id)}/recall`,
    json('POST', {
      expected_revision: revision,
      ...(discardEdits ? { discard_edits: true } : {}),
    }),
  );
  if (!response.ok) await presetResponse(response);
}

export type VersionSelection = Omit<
  NonNullable<Contract['rig_publish']['version_target']>,
  'request_id'
>;
export type VersionView = Contract['preset_versions'];
export type VersionEdit = Contract['preset_version_edit'];
const versionValidator = ajv.compile<VersionView>({
  $defs: schema.$defs,
  $ref: '#/$defs/VersionView',
});
export async function presetVersions(
  kind: LibraryCatalog['items'][number]['kind'],
  id: string,
  edit?: VersionEdit,
): Promise<VersionView> {
  const response = await fetch(
    `/api/v1/presets/catalog/${encodeURIComponent(kind)}/${encodeURIComponent(id)}/versions`,
    edit
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(edit),
        }
      : undefined,
  );
  const value = await presetResponse(response);
  if (!versionValidator(value)) throw new Error('Incompatible preset versions');
  return value;
}

export type MonitoringHistory = Contract['monitoring_history'];
const historyValidator = ajv.compile<MonitoringHistory>({
  $defs: schema.$defs,
  $ref: '#/$defs/History',
});
export async function monitoringHistory(
  signal?: AbortSignal,
): Promise<MonitoringHistory> {
  const response = await fetch('/api/v1/monitor/history', { signal });
  const body = await presetResponse(response);
  if (!historyValidator(body))
    throw new Error('Incompatible monitoring history');
  return body;
}

export type ControlAudit = Contract['control_audit'];
const auditValidator = ajv.compile<ControlAudit>({
  $defs: schema.$defs,
  $ref: '#/$defs/AuditHistory',
});
export async function controlAudit(
  signal?: AbortSignal,
): Promise<ControlAudit> {
  const body = await presetResponse(await fetch('/api/v1/audit', { signal }));
  if (!auditValidator(body)) throw new Error('Incompatible control audit');
  return body;
}

export type RemovalPreview = Contract['removal_preview'];
export type RemovalRequest = Contract['removal_request'];
export type RemovalResult = Contract['removal_result'];
const removalPreviewValidator = ajv.compile<RemovalPreview>({
  $defs: schema.$defs,
  $ref: '#/$defs/RemovalPreview',
});
const removalResultValidator = ajv.compile<RemovalResult>({
  $defs: schema.$defs,
  $ref: '#/$defs/RemovalResult',
});
export async function removalPreview(
  entry: Pick<RemovalRequest, 'entry_kind' | 'id'>,
): Promise<RemovalPreview> {
  const body = await presetResponse(
    await fetch(
      `/api/v1/presets/removal?${new URLSearchParams({ kind: entry.entry_kind, id: entry.id })}`,
    ),
  );
  if (!removalPreviewValidator(body))
    throw new Error('Incompatible deletion preview');
  return body;
}
export async function removePreset(
  request: RemovalRequest,
): Promise<RemovalResult> {
  const body = await presetResponse(
    await fetch('/api/v1/presets/removal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
  if (!removalResultValidator(body))
    throw new Error(
      'Deletion outcome could not be read. Refresh Library before retrying.',
    );
  return body;
}

export type ProtectState = Contract['protect_state'];
const protectValidator = ajv.compile<ProtectState>({
  $defs: schema.$defs,
  $ref: '#/$defs/ProtectState',
});
/** The device-wide performance lock, stored by the daemon (7.22). */
export async function protectState(): Promise<ProtectState> {
  const body = await presetResponse(await fetch('/api/v1/protect'));
  if (!protectValidator(body)) throw new Error('Incompatible Protect state');
  return body;
}
export async function setProtect(on: boolean): Promise<ProtectState> {
  const body = await presetResponse(
    await fetch('/api/v1/protect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ on }),
    }),
  );
  if (!protectValidator(body)) throw new Error('Incompatible Protect state');
  return body;
}

export type KeepReady = Contract['keep_ready'];
const keepReadyValidator = ajv.compile<KeepReady>({
  $defs: schema.$defs,
  $ref: '#/$defs/KeepReady',
});
export async function keepReady(): Promise<KeepReady> {
  const body = await presetResponse(await fetch('/api/v1/presets/keep-ready'));
  if (!keepReadyValidator(body))
    throw new Error('Incompatible Keep ready list');
  return body;
}
export async function recallReadyRig(
  request: Contract['bank_recall'],
): Promise<void> {
  await presetResponse(
    await fetch('/api/v1/presets/keep-ready/recall', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    }),
  );
}
export async function setKeepReady(
  revisions: string[],
  entries?: KeepReady['entries'],
): Promise<KeepReady> {
  const body = await presetResponse(
    await fetch('/api/v1/presets/keep-ready', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revisions, entries }),
    }),
  );
  if (!keepReadyValidator(body))
    throw new Error('Incompatible Keep ready list');
  return body;
}

export type StartupState = Contract['startup_state'];
const startupValidator = ajv.compile<StartupState>({
  $defs: schema.$defs,
  $ref: '#/$defs/StartupState',
});
/** What starts when Oxidal starts: Off, Last played or Pinned (7.25). */
export async function startupState(): Promise<StartupState> {
  const body = await presetResponse(await fetch('/api/v1/startup'));
  if (!startupValidator(body)) throw new Error('Incompatible startup state');
  return body;
}
/** Capture a reviewed saved target and policy atomically; reject stale reviews.
 * @see docs/audio.md
 */
export async function setStartupFollow(
  follow: boolean,
  options: Pick<Contract['startup_update'], 'capture' | 'expected'> = {},
): Promise<StartupState> {
  const body = await presetResponse(
    await fetch('/api/v1/startup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ follow, ...options }),
    }),
  );
  if (!startupValidator(body)) throw new Error('Incompatible startup state');
  return body;
}

export type ModelRemovalPreview = Contract['model_removal_preview'];
export type ModelRemovalResult = Contract['model_removal_result'];
const modelRemovalPreviewValidator = ajv.compile<ModelRemovalPreview>({
  $defs: schema.$defs,
  $ref: '#/$defs/ModelRemovalPreview',
});
const modelRemovalResultValidator = ajv.compile<ModelRemovalResult>({
  $defs: schema.$defs,
  $ref: '#/$defs/ModelRemovalResult',
});
/** What deleting one NAM/IR file would affect; nothing is deleted. */
export async function modelRemovalPreview(
  id: string,
): Promise<ModelRemovalPreview> {
  const body = await presetResponse(
    await fetch(`/api/v1/models/local/removal?${new URLSearchParams({ id })}`),
  );
  if (!modelRemovalPreviewValidator(body))
    throw new Error('Incompatible deletion preview');
  return body;
}
export type FolderRemovalPreview = Contract['folder_removal_preview'];
export type FolderRemovalResult = Contract['folder_removal_result'];
const folderRemovalPreviewValidator = ajv.compile<FolderRemovalPreview>({
  $defs: schema.$defs,
  $ref: '#/$defs/FolderRemovalPreview',
});
const folderRemovalResultValidator = ajv.compile<FolderRemovalResult>({
  $defs: schema.$defs,
  $ref: '#/$defs/FolderRemovalResult',
});
/** Every file in a folder and the folders inside it, and what still uses
 * each, from one check on the device; nothing is deleted. */
export async function folderRemovalPreview(
  path: string,
): Promise<FolderRemovalPreview> {
  const body = await presetResponse(
    await fetch(
      `/api/v1/models/local/removal/folder?${new URLSearchParams({ path })}`,
    ),
  );
  if (!folderRemovalPreviewValidator(body))
    throw new Error('Incompatible deletion preview');
  return body;
}
/** Deletes the unused files of a folder, confirmed by its preview token. */
export async function removeFolderFiles(
  path: string,
  expectedPreview: string,
): Promise<FolderRemovalResult> {
  const body = await presetResponse(
    await fetch('/api/v1/models/local/removal/folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, expected_preview: expectedPreview }),
    }),
  );
  if (!folderRemovalResultValidator(body))
    throw new Error(
      'Deletion outcome could not be read. Refresh Tones and IRs before retrying.',
    );
  return body;
}
/** Deletes one unused NAM/IR file confirmed by its preview token. */
export async function removeModel(
  id: string,
  expectedPreview: string,
): Promise<ModelRemovalResult> {
  const body = await presetResponse(
    await fetch('/api/v1/models/local/removal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, expected_preview: expectedPreview }),
    }),
  );
  if (!modelRemovalResultValidator(body))
    throw new Error(
      'Deletion outcome could not be read. Refresh Sounds before retrying.',
    );
  return body;
}

export type PresetDetails =
  Contract['preset_details']['entries'][number]['details'];
export type DetailsCatalog = Contract['preset_details'];
export type DetailsUpdate = Contract['preset_details_update'];
const detailsValidator = ajv.compile<DetailsCatalog>({
  $defs: schema.$defs,
  $ref: '#/$defs/DetailsCatalog',
});
export async function presetDetails(
  update?: DetailsUpdate,
): Promise<DetailsCatalog> {
  const url = '/api/v1/presets/details';
  const checked = (body: unknown) => {
    if (!detailsValidator(body)) throw new Error('Incompatible preset details');
    return body;
  };
  return update
    ? checked(await presetResponse(await fetch(url, json('POST', update))))
    : sharedRead(url, checked);
}

export type MediaLibrary = Contract['media_library'];
export type MediaAsset = MediaLibrary['assets'][number];
export type AssetUpdate = Contract['media_asset_update'];
export type UploadState = Contract['media_upload_state'];
export type PlayerSnapshot = Contract['player_snapshot'];
export type PlayerRequest = Contract['player_request'];
export type SongView = Contract['song_view'];
export type SongList = Contract['song_list'];
export type SongImportStems = Contract['song_import_stems'];
export type SongSaveMix = Contract['song_save_mix'];
export type SongMixRevision = Contract['song_mix_revision'];
export type SavedSongMix = SongView['mixes'][number];
export type SongSplitJob = Contract['song_split_job'];
export type SongStartSplit = Contract['song_start_split'];
export type SongLinks = Contract['song_links'];
export type SongLinkUpdate = Contract['song_link_update'];
export type PracticeTiming = Contract['practice_timing'];
export type SongTimelineView = Contract['song_timeline'];
export type SaveSongTimeline = Contract['save_song_timeline'];
export type SongPeaks = Contract['song_peaks'];
const timelineValidator = ajv.compile<SongTimelineView>({
  $defs: schema.$defs,
  $ref: '#/$defs/TimelineView',
});
const peaksValidator = ajv.compile<SongPeaks>({
  $defs: schema.$defs,
  $ref: '#/$defs/Peaks',
});
const songValidator = ajv.compile<SongView>({
  $defs: schema.$defs,
  $ref: '#/$defs/SongView',
});
const savedMixValidator = ajv.compile<SavedSongMix>({
  $defs: schema.$defs,
  $ref: '#/$defs/SavedMix',
});
const splitJobValidator = ajv.compile<SongSplitJob>({
  $defs: schema.$defs,
  $ref: '#/$defs/SplitJob',
});
type SplitOptions = Contract['song_split_options'];
const splitOptionsValidator = ajv.compile<SplitOptions>({
  $defs: schema.$defs,
  $ref: '#/$defs/Options',
});
const songLinksValidator = ajv.compile<SongLinks>({
  $defs: schema.$defs,
  $ref: '#/$defs/Links',
});
const timingValidator = ajv.compile<PracticeTiming>({
  $defs: schema.$defs,
  $ref: '#/$defs/Timing',
});
const mediaLibraryValidator = ajv.compile<MediaLibrary>({
  $defs: schema.$defs,
  $ref: '#/$defs/MediaLibrary',
});
const mediaAssetValidator = ajv.compile<MediaAsset>({
  $defs: schema.$defs,
  $ref: '#/$defs/MediaManifest',
});
const uploadValidator = ajv.compile<UploadState>({
  $defs: schema.$defs,
  $ref: '#/$defs/UploadState',
});
const playerValidator = ajv.compile<PlayerSnapshot>({
  $defs: schema.$defs,
  $ref: '#/$defs/PlayerSnapshot',
});
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
function uploadBody(body: unknown): UploadState {
  if (!uploadValidator(body)) throw new Error('Incompatible upload state');
  return body;
}

/** Backing tracks and other session media kept on the device.
 * @see docs/media.md
 */
export async function mediaLibrary(): Promise<MediaLibrary> {
  const body = await presetResponse(await fetch('/api/v1/media'));
  if (!mediaLibraryValidator(body)) throw new Error('Incompatible media list');
  return body;
}
/** Rename or re-trim a track; the files never change. */
export async function updateAsset(
  id: string,
  update: AssetUpdate,
): Promise<MediaAsset> {
  const body = await presetResponse(
    await fetch(
      `/api/v1/media/assets/${encodeURIComponent(id)}`,
      json('PATCH', update),
    ),
  );
  if (!mediaAssetValidator(body)) throw new Error('Incompatible media file');
  return body;
}
/** Refused with 409 while the track plays or a job uses it. */
export async function deleteAsset(id: string): Promise<void> {
  const response = await fetch(
    `/api/v1/media/assets/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  if (!response.ok) await presetResponse(response);
}
export const originalPath = (id: string) =>
  `/api/v1/media/assets/${encodeURIComponent(id)}/original`;

const songPath = (source: string) =>
  `/api/v1/media/songs/${encodeURIComponent(source)}`;

type CurrentSplit = Contract['song_current_split'];
const currentSplitValidator = ajv.compile<CurrentSplit>({
  $defs: schema.$defs,
  $ref: '#/$defs/CurrentSplit',
});

/** The split running on this device, or null. */
export async function currentSplit(): Promise<CurrentSplit | null> {
  const body = await presetResponse(await fetch('/api/v1/media/split-job'));
  if (body === null) return null;
  if (!currentSplitValidator(body)) throw new Error('Incompatible split job');
  return body;
}

const songListValidator = ajv.compile<SongList>({
  $defs: schema.$defs,
  $ref: '#/$defs/SongList',
});

/** Every song with stems, newest first. */
export async function songList(): Promise<SongList> {
  const body = await presetResponse(await fetch('/api/v1/media/songs'));
  if (!songListValidator(body)) throw new Error('Incompatible song list');
  return body;
}

export async function songView(source: string): Promise<SongView> {
  const body = await presetResponse(await fetch(songPath(source)));
  if (!songValidator(body)) throw new Error('Incompatible song');
  return body;
}

export async function importSongStems(
  request: SongImportStems,
): Promise<MediaAsset> {
  const body: unknown = await presetResponse(
    await fetch('/api/v1/media/songs/import-stems', json('POST', request)),
  );
  if (!mediaAssetValidator(body)) throw new Error('Incompatible backing track');
  return body;
}

export async function saveSongMix(
  source: string,
  update: SongSaveMix,
): Promise<SavedSongMix> {
  const body = await presetResponse(
    await fetch(`${songPath(source)}/mixes`, json('POST', update)),
  );
  if (!savedMixValidator(body)) throw new Error('Incompatible stem mix');
  return body;
}

export async function deleteSongMix(source: string, target: SongMixRevision) {
  const response = await fetch(
    `${songPath(source)}/mixes`,
    json('DELETE', target),
  );
  if (!response.ok) await presetResponse(response);
}

export async function splitOptions(): Promise<SplitOptions> {
  const body = await presetResponse(await fetch('/api/v1/media/split-options'));
  if (!splitOptionsValidator(body))
    throw new Error('Incompatible split options');
  return body;
}

export type SplitterSetup = Contract['splitter_setup'];
const splitterSetupValidator = ajv.compile<SplitterSetup>({
  $defs: schema.$defs,
  $ref: '#/$defs/SplitterSetup',
});
async function parseSplitterSetup(response: Response): Promise<SplitterSetup> {
  const body = await presetResponse(response);
  if (!splitterSetupValidator(body))
    throw new Error('Incompatible splitter setup');
  return body;
}
export async function splitterSetup(): Promise<SplitterSetup> {
  return parseSplitterSetup(
    await fetch('/api/v1/media/splitter', { cache: 'no-store' }),
  );
}
export async function installSplitterModel(
  mode: SplitterSetup['models'][number]['mode'],
): Promise<SplitterSetup> {
  const body: Contract['splitter_install'] = { termsAccepted: true };
  return parseSplitterSetup(
    await fetch(`/api/v1/media/splitter/${mode}`, json('POST', body)),
  );
}
export async function removeSplitterModel(
  mode: SplitterSetup['models'][number]['mode'],
): Promise<SplitterSetup> {
  return parseSplitterSetup(
    await fetch(`/api/v1/media/splitter/${mode}`, { method: 'DELETE' }),
  );
}

export async function songSplitJob(
  source: string,
): Promise<SongSplitJob | null> {
  const body = await presetResponse(
    await fetch(`${songPath(source)}/split-job`),
  );
  if (body === null) return null;
  if (!splitJobValidator(body)) throw new Error('Incompatible split job');
  return body;
}

export async function startSongSplit(
  source: string,
  request: SongStartSplit,
): Promise<SongSplitJob> {
  const body = await presetResponse(
    await fetch(`${songPath(source)}/split-job`, json('POST', request)),
  );
  if (!splitJobValidator(body)) throw new Error('Incompatible split job');
  return body;
}

export async function cancelSongSplit(source: string) {
  const response = await fetch(`${songPath(source)}/split-job`, {
    method: 'DELETE',
  });
  if (!response.ok) await presetResponse(response);
}

/** The presets and the room each part makes, from moment to moment.
 * @see docs/media.md
 */
export async function songTimeline(
  source: string,
  save?: SaveSongTimeline,
): Promise<SongTimelineView> {
  const body = await presetResponse(
    await fetch(`${songPath(source)}/timeline`, save && json('PUT', save)),
  );
  if (!timelineValidator(body)) throw new Error('Incompatible song timeline');
  return body;
}

/** How loud one stretch of a track is, in `count` steps from 0 to 255. */
export async function songPeaks(
  asset: string,
  from: number,
  to: number,
  count: number,
): Promise<SongPeaks> {
  const body = await presetResponse(
    await fetch(
      `/api/v1/media/assets/${encodeURIComponent(asset)}/peaks?from=${from}&to=${to}&count=${count}`,
    ),
  );
  if (!peaksValidator(body)) throw new Error('Incompatible waveform');
  return body;
}

export async function songLinks(update?: SongLinkUpdate): Promise<SongLinks> {
  const body = await presetResponse(
    await fetch('/api/v1/media/song-links', update && json('POST', update)),
  );
  if (!songLinksValidator(body)) throw new Error('Incompatible backing links');
  return body;
}

export async function practiceTiming(
  asset: string,
  analyse = false,
): Promise<PracticeTiming | null> {
  const body = await presetResponse(
    await fetch(`/api/v1/media/assets/${encodeURIComponent(asset)}/timing`, {
      method: analyse ? 'POST' : 'GET',
    }),
  );
  if (body === null) return null;
  if (!timingValidator(body)) throw new Error('Incompatible song timing');
  return body;
}

export const stemWavPath = (source: string, split: string, role: string) =>
  `${songPath(source)}/splits/${encodeURIComponent(split)}/stems/${encodeURIComponent(role)}/wav`;
export const stemArchivePath = (source: string, split: string) =>
  `${songPath(source)}/splits/${encodeURIComponent(split)}/stems.zip`;

export async function deleteSongSplit(source: string, split: string) {
  const response = await fetch(
    `${songPath(source)}/splits/${encodeURIComponent(split)}`,
    { method: 'DELETE' },
  );
  if (!response.ok) await presetResponse(response);
}

/** A chunk sent at an offset the device has not confirmed; resume from `state`. */
export class OffsetConflict extends Error {
  constructor(readonly state: UploadState) {
    super('The upload offset moved');
    this.name = 'OffsetConflict';
  }
}
export async function startUpload(
  name: string,
  size: number,
  kind: 'backing' | 'stem' | 'dry' = 'backing',
): Promise<UploadState> {
  return uploadBody(
    await presetResponse(
      await fetch(
        '/api/v1/media/uploads',
        json(
          'POST',
          kind === 'backing' ? { name, size } : { name, size, [kind]: true },
        ),
      ),
    ),
  );
}
export async function sendChunk(
  id: string,
  offset: number,
  chunk: Blob,
  signal?: AbortSignal,
): Promise<UploadState> {
  const response = await fetch(
    `/api/v1/media/uploads/${encodeURIComponent(id)}?offset=${offset}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: chunk,
      signal,
    },
  );
  if (response.status === 409) {
    const body: unknown = await response.json().catch(() => null);
    if (uploadValidator(body)) throw new OffsetConflict(body);
    throw deviceError(body, 409, 'The upload is busy');
  }
  return uploadBody(await presetResponse(response));
}
export async function uploadStatus(id: string): Promise<UploadState> {
  return uploadBody(
    await presetResponse(
      await fetch(`/api/v1/media/uploads/${encodeURIComponent(id)}`),
    ),
  );
}
/** Continue a duplicate as a second copy. */
export async function importCopy(id: string): Promise<UploadState> {
  return uploadBody(
    await presetResponse(
      await fetch(
        `/api/v1/media/uploads/${encodeURIComponent(id)}/import`,
        json('POST', { copy: true }),
      ),
    ),
  );
}
export async function cancelUpload(id: string): Promise<void> {
  const response = await fetch(
    `/api/v1/media/uploads/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
  if (!response.ok && response.status !== 404) await presetResponse(response);
}

/** Validate a backing player snapshot from a response or the event stream. */
export function parsePlayer(value: unknown): PlayerSnapshot {
  if (!playerValidator(value)) throw new Error('Incompatible player state');
  return value;
}
/** Every player control in the app goes through this one daemon handler.
 * @see docs/media.md
 */
export async function playerCommand(
  request: PlayerRequest,
): Promise<PlayerSnapshot> {
  return parsePlayer(
    await presetResponse(
      await fetch('/api/v1/player/commands', json('POST', request)),
    ),
  );
}
/** Reorder the Backing list; refused under Protect or when the set changed. */
export async function setPlayerOrder(order: string[]): Promise<PlayerSnapshot> {
  return parsePlayer(
    await presetResponse(
      await fetch('/api/v1/player/order', json('PUT', { order })),
    ),
  );
}

export type VenueState = Contract['venue_state'];
export type VenueRequest = Contract['venue_request'];
export type VenueCommand = VenueRequest['command'];
type VenueProfile = VenueState['profiles'][number];
export type VenueSettings = VenueProfile['eq'];
export type VenueBand = VenueSettings['bands'][number];
const venueValidator = ajv.compile<VenueState>({
  $defs: schema.$defs,
  $ref: '#/$defs/VenueState',
});
/** Validate a venue EQ state from a response or the event stream. */
export function parseVenue(value: unknown): VenueState {
  if (!venueValidator(value)) throw new Error('Incompatible venue EQ state');
  return value;
}
/** Another client changed the venue EQ first; `state` is the device's now. */
export class VenueConflict extends Error {
  constructor(readonly state: VenueState) {
    super('Someone else changed the venue EQ');
    this.name = 'VenueConflict';
  }
}
/** The venue EQ: profiles, the active one, bypass and any unsaved preview.
 * @see docs/media.md
 */
export async function venueState(): Promise<VenueState> {
  return parseVenue(await presetResponse(await fetch('/api/v1/venues')));
}
/** Every venue EQ change goes through this one revision-checked handler.
 * A stale revision throws `VenueConflict` carrying the current state.
 * @see docs/media.md
 */
export async function venueCommand(request: VenueRequest): Promise<VenueState> {
  const response = await fetch(
    '/api/v1/venues/commands',
    json('POST', request),
  );
  if (response.status === 409) {
    const body: unknown = await response.json().catch(() => null);
    if (venueValidator(body)) throw new VenueConflict(body);
    throw deviceError(body, 409, 'The venue EQ changed');
  }
  return parseVenue(await presetResponse(response));
}
/** Keeps an unsaved venue preview from being discarded while it is edited. */
export async function keepVenuePreview(): Promise<void> {
  const response = await fetch('/api/v1/venues/preview/keep', {
    method: 'POST',
  });
  if (!response.ok) await presetResponse(response);
}

export type CaptureState = Contract['capture_state'];
export type CaptureJob = NonNullable<CaptureState['job']>;
export type ReampRequest = Contract['reamp_request'];
const captureValidator = ajv.compile<CaptureState>({
  $defs: schema.$defs,
  $ref: '#/$defs/CaptureState',
});
async function captureResponse(response: Response): Promise<CaptureState> {
  const body = await presetResponse(response);
  if (!captureValidator(body)) throw new Error('Incompatible recording state');
  return body;
}
/** The current or last Record DI / reamp job; it survives a closed page. */
export async function captureState(): Promise<CaptureState> {
  return captureResponse(await fetch('/api/v1/capture'));
}
/** Records the raw guitar (before trim, gate and effects) as a DI. */
export async function recordDi(): Promise<CaptureState> {
  return captureResponse(
    await fetch('/api/v1/capture/record-di', { method: 'POST' }),
  );
}
/** Reamps a DI through the rig that is playing now. */
export async function startReamp(request: ReampRequest): Promise<CaptureState> {
  return captureResponse(
    await fetch('/api/v1/capture/reamp', json('POST', request)),
  );
}
/** Plays a dry recording through any saved preset without sound, and keeps the
 * result in Library. What is playing carries on.
 * @see docs/media.md
 */
export async function playThrough(request: {
  revision: string;
  recording: string;
  seconds: number;
  keep: string;
}): Promise<void> {
  await presetResponse(
    await fetch('/api/v1/listen', json('POST', { kind: 'rig', ...request })),
  );
}
/** Stop and keep (`keep`), or Cancel and discard. */
export async function stopCapture(keep: boolean): Promise<CaptureState> {
  return captureResponse(
    await fetch('/api/v1/capture/stop', json('POST', { keep })),
  );
}
export const wavPath = (id: string) =>
  `/api/v1/media/assets/${encodeURIComponent(id)}/wav`;

export type SheetPage = Contract['sheet_page'];
export type SheetDocument = Contract['sheet_document'];
export type SheetWrite = Contract['sheet_write'];
export type SheetMutation = Contract['sheet_mutation'];
export type SheetLinks = Contract['sheet_links'];
export type SheetLinkUpdate = Contract['sheet_link_update'];
export type SheetReferences = Contract['sheet_references'];
export type SheetArchive = Contract['sheet_archive'];
export type SheetRestore = Contract['sheet_restore'];
export type SheetRestored = Contract['sheet_restored'];

const sheetValidators = {
  sheet_page: ajv.compile<SheetPage>({
    $defs: schema.$defs,
    $ref: '#/$defs/SheetPage',
  }),
  sheet_document: ajv.compile<SheetDocument>({
    $defs: schema.$defs,
    $ref: '#/$defs/SheetDocument',
  }),
  sheet_mutation: ajv.compile<SheetMutation>({
    $defs: schema.$defs,
    $ref: '#/$defs/SheetMutation',
  }),
  sheet_links: ajv.compile<SheetLinks>({
    $defs: schema.$defs,
    $ref: '#/$defs/SheetLinks',
  }),
  sheet_references: ajv.compile<SheetReferences>({
    $defs: schema.$defs,
    $ref: '#/$defs/SheetReferences',
  }),
  sheet_archive: ajv.compile<SheetArchive>({
    $defs: schema.$defs,
    $ref: '#/$defs/SheetArchive',
  }),
  sheet_restored: ajv.compile<SheetRestored>({
    $defs: schema.$defs,
    $ref: '#/$defs/SheetRestored',
  }),
};
const sheetFailureValidator = ajv.compile<Contract['sheet_failure']>({
  $defs: schema.$defs,
  $ref: '#/$defs/SheetFailure',
});

/** A retained damaged-file digest is used only for an explicit reviewed restore. */
export class SheetRequestError extends DeviceError {
  readonly damagedSha256: string | undefined;
  constructor(body: Contract['sheet_failure'], status: number) {
    super(body.error, body.code, status);
    this.damagedSha256 = body.damaged_sha256 ?? undefined;
  }
}

async function sheetResponse<K extends keyof typeof sheetValidators>(
  key: K,
  path: string,
  init?: RequestInit,
): Promise<Contract[K]> {
  const response = await fetch(`/api/v1/media/sheets${path}`, {
    cache: 'no-store',
    ...init,
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (sheetFailureValidator(body))
      throw new SheetRequestError(body, response.status);
    throw deviceError(
      body,
      response.status,
      'The device could not read or save the chord sheet.',
    );
  }
  if (!sheetValidators[key](body))
    throw new Error('Incompatible chord-sheet response');
  return body as Contract[K];
}

/** Device-owned sheets preserve source text and use revision-checked writes.
 * @see docs/media.md
 */
export function chordSheets(after?: string): Promise<SheetPage> {
  return sheetResponse(
    'sheet_page',
    `?limit=50${after ? `&after=${encodeURIComponent(after)}` : ''}`,
  );
}
export function chordSheet(id: string): Promise<SheetDocument> {
  return sheetResponse('sheet_document', `/${encodeURIComponent(id)}`);
}
export function saveChordSheet(
  id: string | null,
  write: SheetWrite,
): Promise<SheetMutation> {
  return sheetResponse(
    'sheet_mutation',
    id ? `/${encodeURIComponent(id)}` : '',
    json(id ? 'PATCH' : 'POST', write),
  );
}
export function deleteChordSheet(
  id: string,
  request: Contract['sheet_delete'],
): Promise<SheetMutation> {
  return sheetResponse(
    'sheet_mutation',
    `/${encodeURIComponent(id)}`,
    json('DELETE', request),
  );
}
export function chordSheetReferences(id: string): Promise<SheetReferences> {
  return sheetResponse(
    'sheet_references',
    `/${encodeURIComponent(id)}/references`,
  );
}
export function chordSheetLinks(): Promise<SheetLinks> {
  return sheetResponse('sheet_links', '/links');
}
export function linkChordSheet(request: SheetLinkUpdate): Promise<SheetLinks> {
  return sheetResponse('sheet_links', '/links', json('PUT', request));
}
export function restoreChordSheets(
  request: SheetRestore,
): Promise<SheetRestored> {
  return sheetResponse('sheet_restored', '/restore', json('POST', request));
}
export function parseSheetArchive(body: unknown): SheetArchive {
  if (!sheetValidators.sheet_archive(body))
    throw new Error('This is not an Oxidal chord-sheet backup.');
  return body;
}
export const chordSheetExport = (id: string) =>
  `/api/v1/media/sheets/${encodeURIComponent(id)}/export`;
export const chordSheetBackup = '/api/v1/media/sheets/backup';

export type BackupSizes = Contract['backup_sizes'];
export type RestoreStatus = Contract['restore_status'];
export type RestoreState = NonNullable<RestoreStatus['restore']>;
const backupSizesValidator = ajv.compile<BackupSizes>({
  $defs: schema.$defs,
  $ref: '#/$defs/BackupSizes',
});
const restoreStatusValidator = ajv.compile<RestoreStatus>({
  $defs: schema.$defs,
  $ref: '#/$defs/RestoreStatus',
});
const restoreStateValidator = ajv.compile<RestoreState>({
  $defs: schema.$defs,
  $ref: '#/$defs/RestoreState',
});
function restoreBody(body: unknown): RestoreState {
  if (!restoreStateValidator(body))
    throw new Error('Incompatible backup response');
  return body;
}

/** The whole library as one file, streamed by the device.
 * @see docs/library.md#library-backup
 */
export const libraryBackup = (recordings: boolean) =>
  `/api/v1/backup/library?recordings=${recordings}`;
/** One preset made in Oxidal, with its captures and IRs, as a small backup. */
export const presetBackup = (revision: string) =>
  `/api/v1/backup/preset/${encodeURIComponent(revision)}`;
/** One NAM capture or IR on the device, as it was stored. */
export const modelDownload = (id: string) =>
  `/api/v1/models/local/${encodeURIComponent(id)}/download`;
export async function backupSizes(): Promise<BackupSizes> {
  const body = await presetResponse(await fetch('/api/v1/backup/sizes'));
  if (!backupSizesValidator(body))
    throw new Error('Incompatible backup response');
  return body;
}
export async function restoreStatus(): Promise<RestoreStatus> {
  const body = await presetResponse(
    await fetch('/api/v1/restore', { cache: 'no-store' }),
  );
  if (!restoreStatusValidator(body))
    throw new Error('Incompatible backup response');
  return body;
}
/** Starts a load, or continues the open one for the same file. */
export async function startRestore(
  name: string,
  bytes: number,
): Promise<RestoreState> {
  return restoreBody(
    await presetResponse(
      await fetch('/api/v1/restore', json('POST', { name, bytes })),
    ),
  );
}
/** Sends one piece. A piece at the wrong place answers where to continue. */
export async function sendRestorePiece(
  id: string,
  offset: number,
  piece: Blob,
  signal?: AbortSignal,
): Promise<RestoreState> {
  const response = await fetch(
    `/api/v1/restore/${encodeURIComponent(id)}?offset=${offset}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: piece,
      signal,
    },
  );
  if (response.status === 409) {
    const body: unknown = await response.json().catch(() => null);
    if (restoreStateValidator(body)) return body;
    throw deviceError(body, 409, 'The device is busy');
  }
  return restoreBody(await presetResponse(response));
}
export async function applyRestore(id: string): Promise<RestoreState> {
  return restoreBody(
    await presetResponse(
      await fetch(`/api/v1/restore/${encodeURIComponent(id)}/apply`, {
        method: 'POST',
      }),
    ),
  );
}
/** Cancels the open load, or closes the message of one that is over. */
export async function closeRestore(): Promise<void> {
  const response = await fetch('/api/v1/restore', { method: 'DELETE' });
  if (!response.ok) await presetResponse(response);
}

export type AudioChangeState = Contract['audio_change_state'];
export type AudioChangeRequest = Contract['audio_change_request'];
const audioChangeValidator = ajv.compile<AudioChangeState>({
  $defs: schema.$defs,
  $ref: '#/$defs/AudioChangeState',
});
/** Hardware confirmation and expiry are owned by the daemon, including browser loss.
 * @see docs/audio.md
 */
export async function audioChange(
  request?: AudioChangeRequest,
): Promise<AudioChangeState> {
  const body = await presetResponse(
    await fetch(
      '/api/v1/audio/change',
      request ? json('POST', request) : { cache: 'no-store' },
    ),
  );
  if (!audioChangeValidator(body))
    throw new Error('Incompatible audio confirmation response');
  if (
    ['restarting', 'proving', 'reverting'].includes(body.phase) &&
    (!body.id ||
      !body.owner ||
      !body.previous ||
      !body.candidate ||
      (body.phase === 'proving' && body.remaining_ms == null))
  )
    throw new Error('Incomplete audio confirmation response');
  return body;
}

export async function sendTempo(command: Contract['tempo_command']) {
  const response = await fetch('/api/v1/tempo', json('POST', command));
  const body = await presetResponse(response);
  if (!tempoValidator(body)) throw new Error('Incompatible tempo state');
  return body;
}
const tempoValidator = ajv.compile<Contract['tempo_state']>({
  $defs: schema.$defs,
  $ref: '#/$defs/TempoState',
});

export type MetronomeState = Contract['metronome_state'];
export type MetronomeRequest = Contract['metronome_request'];
/** Saves metronome settings, starts or stops the click, or changes its tempo. */
export async function sendMetronome(request: MetronomeRequest) {
  const response = await fetch('/api/v1/metronome', json('POST', request));
  const body = await presetResponse(response);
  if (!metronomeValidator(body))
    throw new Error('Incompatible metronome state');
  return body;
}
const metronomeValidator = ajv.compile<MetronomeState>({
  $defs: schema.$defs,
  $ref: '#/$defs/MetronomeState',
});

const captureLevelsValidator = ajv.compile<Contract['capture_levels']>({
  $defs: schema.$defs,
  $ref: '#/$defs/CaptureLevels',
});
export async function captureLevels(id: string) {
  const body = await presetResponse(
    await fetch('/api/v1/models/local/' + encodeURIComponent(id) + '/levels'),
  );
  if (!captureLevelsValidator(body))
    throw new Error('Incompatible capture levels');
  return body;
}

export type CanvasNotes = Contract['canvas_notes'];
export type CanvasNotesUpdate = Contract['canvas_notes_update'];
const canvasNotesValidator = ajv.compile<CanvasNotes>({
  $defs: schema.$defs,
  $ref: '#/$defs/CanvasNotes',
});

/**
 * The notes kept beside the preset at `revision`. The device keeps them per
 * preset, so every version of a preset shows the same notes.
 */
export async function canvasNotes(
  revision: string,
  signal?: AbortSignal,
): Promise<CanvasNotes> {
  const body = await presetResponse(
    await fetch(`/api/v1/presets/rigs/${encodeURIComponent(revision)}/notes`, {
      signal,
    }),
  );
  if (!canvasNotesValidator(body)) throw new Error('Incompatible notes');
  return body;
}

/** Replace the preset's notes; `expected` is the revision last read. */
export async function saveCanvasNotes(
  revision: string,
  update: CanvasNotesUpdate,
): Promise<CanvasNotes> {
  const body = await presetResponse(
    await fetch(
      `/api/v1/presets/rigs/${encodeURIComponent(revision)}/notes`,
      json('PUT', update),
    ),
  );
  if (!canvasNotesValidator(body)) throw new Error('Incompatible notes');
  return body;
}

export type SceneNotes = Contract['scene_notes'];
const sceneNotesValidator = ajv.compile<SceneNotes>({
  $defs: schema.$defs,
  $ref: '#/$defs/SceneNotes',
});

export async function sceneNotes(
  revision: string,
  signal?: AbortSignal,
  update?: Contract['scene_notes_update'],
): Promise<SceneNotes> {
  const body = await presetResponse(
    await fetch(
      `/api/v1/presets/rigs/${encodeURIComponent(revision)}/scene-notes`,
      update ? json('PUT', update) : { signal },
    ),
  );
  if (!sceneNotesValidator(body)) throw new Error('Incompatible scene notes');
  return body;
}
