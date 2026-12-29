// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { useConfirm } from '../components/ui/confirm';
import { ActionRow, FormField, FormGrid } from '../components/ui/form-layout';
import { Caption, Eyebrow, Title } from '../components/ui/text';
import {
  AuditionPlayer,
  type BackingPreview,
  type LoadPreview,
} from './audition-player';
import { ToneExplorer } from './tone-explorer';

type Sound = {
  revision: string;
  scene?: string | null;
  family?: string;
  version?: string;
};
type Name = {
  name: string;
  scene_name?: string | null;
  version_name?: string | null;
};
type Passage = {
  recording: string;
  start: number;
  seconds: number;
  guitar: string;
  pickup: string;
  tuning: string;
  level: string;
  passage: string;
};
type Taste = { guitar: string; context: string; reason: string };
type Preference = Taste & { id: string; choice: string; sound?: Sound | null };
type Note = { id: string; text: string };
export type Take = Partial<Name & Sound> & {
  label: 'A' | 'B' | 'C';
  url: string;
  original?: boolean;
  scenes?: { id: string; name: string }[];
  raw_lufs?: number;
  gain_db?: number;
  details?: {
    version_name?: string | null;
    resources?: { id: string; kind: string; sha256: string }[];
    captures?: { id: string; profile: string; sha256: string }[];
    effects?: { id: string; uri: string; controls: Record<string, number> }[];
    gains?: { node: string; values: number[] }[];
    scene_settings?: {
      gains?: { node: string; port: number; value: number }[];
      controls?: { node: string; symbol: string; value: number }[];
      bypass?: { node: string; value: boolean }[];
      native_controls?: { node: string; parameter: string; value: number }[];
      native_bypass?: { node: string; block: string; value: boolean }[];
    } | null;
  };
  measurements?: unknown;
};
type Comparison = {
  id: string;
  passage: Passage;
  status: 'rendering' | 'ready' | 'failed' | 'cancelled';
  progress: number;
  experiment?: { remaining_rounds: number; rounds: number };
  error?: string;
  stale: string[];
  takes: Take[];
  vote?: string | null;
  revealed: boolean;
  kept?: { revision: string; name: string } | null;
};
export type AuditionState = {
  recordings: { id: string; title: string; seconds: number }[];
  sounds: (Sound & Name)[];
  gear: unknown[];
  phrases?: Passage[];
  preferences: Preference[];
  notes?: Note[];
  comparison: Comparison | null;
};
export type AuditionCommand =
  | { action: 'start'; sounds: Sound[]; passage: Passage }
  | {
      action: 'cancel' | 'next' | 'resume' | 'retry' | 'discard' | 'reveal';
      id: string;
    }
  | { action: 'vote'; id: string; label: string }
  | {
      action: 'keep';
      id: string;
      label: string;
      name: string;
      scenes: string[];
    }
  | ({ action: 'save_preference'; id: string } & Taste)
  | ({ action: 'correct'; preference: string } & (
      Omit<Preference, 'id'> | { text: string }
    ))
  | { action: 'forget'; preference: string }
  | { action: 'reset'; confirm: true };
type Send = (command: AuditionCommand) => void;

const card = 'grid min-w-0 gap-3 rounded-xl border border-border bg-card p-4';
const nameOf = (sound: Partial<Name>) =>
  [sound.name, sound.version_name, sound.scene_name]
    .filter(Boolean)
    .join(' · ');
const read = (data: FormData, key: string) =>
  String(data.get(key) ?? '').trim();
const identity = (sound: Sound) =>
  JSON.stringify([
    sound.revision,
    sound.scene ?? null,
    sound.family,
    sound.version,
  ]);

function Setup({ state, send }: { state: AuditionState; send: Send }) {
  const { recordings, sounds, phrases = [] } = state;
  const [recall, setRecall] = useState('');
  const saved = recall ? phrases[Number(recall)] : undefined;
  const [input, setInput] = useState('');
  const [labelsForPassage, setLabelsForPassage] = useState<Partial<Passage>>(
    {},
  );
  const recording =
    recordings.find((r) => r.id === (input || saved?.recording)) ??
    recordings[0];
  // Prefer different opening sounds over three scenes of one preset.
  const byId = new Map(sounds.map((s) => [identity(s), s]));
  const [picked, setIds] = useState<string[]>();
  const ids =
    picked ??
    [...sounds.filter((s) => !s.scene), ...sounds.filter((s) => s.scene)]
      .slice(0, 3)
      .map(identity);
  const selections = ids.flatMap((id) => byId.get(id) ?? []);
  const unique = selections.length === 3 && new Set(ids).size === 3;
  const labels = [
    ['passage', 'Passage', 'Soft and hard picking'],
    ['guitar', 'Guitar', 'Studio guitar'],
    ['pickup', 'Pickup', 'Bridge'],
    ['tuning', 'Tuning', 'Standard E'],
    ['level', 'Input level', '−12 dBFS peak'],
  ] as const;
  return (
    <form
      className={card}
      onSubmit={(e) => {
        e.preventDefault();
        if (!recording || !unique) return;
        const data = new FormData(e.currentTarget);
        send({
          action: 'start',
          sounds: selections.map(({ revision, scene, family, version }) => ({
            revision,
            scene,
            family,
            version,
          })),
          passage: {
            recording: recording.id,
            start: Number(data.get('start')),
            seconds: Number(data.get('seconds')),
            guitar: read(data, 'guitar'),
            pickup: read(data, 'pickup'),
            tuning: read(data, 'tuning'),
            level: read(data, 'level'),
            passage: read(data, 'passage'),
          },
        });
      }}
    >
      <Title as="h3" size="sm">
        One passage, three sounds
      </Title>
      <Caption>
        Include the original and two alternatives. Oxidal shuffles their letters
        and matches playback levels for this browser. Your rig stays as it is.
      </Caption>
      {recording ? (
        <>
          {phrases.length > 0 && (
            <FormField>
              Saved passage
              <select
                value={recall}
                onChange={(e) => {
                  setRecall(e.target.value);
                  setLabelsForPassage(
                    e.target.value
                      ? (phrases[Number(e.target.value)] ?? {})
                      : {},
                  );
                  setInput('');
                }}
              >
                <option value="">New passage</option>
                {phrases.map((p, i) => (
                  <option
                    key={i}
                    value={i}
                    disabled={!recordings.some((r) => r.id === p.recording)}
                  >
                    {p.passage} · {p.guitar} · {p.start}s
                  </option>
                ))}
              </select>
            </FormField>
          )}
          <FormField>
            DI recording
            <select
              value={recording.id}
              onChange={(e) => {
                setInput(e.target.value);
                setRecall('');
              }}
            >
              {recordings.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} · {r.seconds.toFixed(1)}s
                </option>
              ))}
            </select>
          </FormField>
          <FormGrid
            key={JSON.stringify([recording.id, recall])}
            className="my-0 gap-3"
          >
            <FormField>
              Start (seconds)
              <input
                name="start"
                type="number"
                min={0}
                step="any"
                required
                defaultValue={saved?.start ?? 0}
              />
            </FormField>
            <FormField>
              Length (2–20 seconds)
              <input
                name="seconds"
                type="number"
                min={2}
                max={20}
                step="any"
                required
                defaultValue={
                  saved?.seconds ?? Math.min(10, Math.floor(recording.seconds))
                }
              />
            </FormField>
            {labels.map(([key, title, example]) => (
              <FormField key={key}>
                {title}
                <input
                  name={key}
                  required
                  pattern=".*\S.*"
                  maxLength={80}
                  placeholder={example}
                  value={labelsForPassage[key] ?? ''}
                  onChange={(event) =>
                    setLabelsForPassage({
                      ...labelsForPassage,
                      [key]: event.target.value,
                    })
                  }
                />
              </FormField>
            ))}
          </FormGrid>
          <Caption>
            Try chords, sustained notes with pauses, muted rhythm, bends, fast
            picking, volume roll-off or swells.
          </Caption>
        </>
      ) : (
        <Caption>
          Record a dry guitar passage of at least two seconds in DI and reamps
          first.
        </Caption>
      )}
      {sounds.length >= 3 ? (
        <>
          {['Original', 'Alternative 1', 'Alternative 2'].map((title, i) => (
            <FormField key={title}>
              {title}
              <select
                value={byId.has(ids[i] ?? '') ? ids[i] : ''}
                onChange={(e) =>
                  setIds(ids.map((id, j) => (j === i ? e.target.value : id)))
                }
              >
                <option value="" disabled>
                  Choose a saved sound
                </option>
                {sounds.map((s) => (
                  <option key={identity(s)} value={identity(s)}>
                    {nameOf(s)}
                    {s.scene ? '' : ' · Opening'}
                  </option>
                ))}
              </select>
            </FormField>
          ))}
          {!unique && (
            <Caption role="alert">Pick three different sounds.</Caption>
          )}
        </>
      ) : (
        <Caption>
          Save at least three presets or scenes in Mine to compare them.
        </Caption>
      )}
      <ActionRow>
        <Button type="submit" disabled={!recording || !unique}>
          Prepare blind audition
        </Button>
      </ActionRow>
    </form>
  );
}

function TasteFields({ initial }: { initial: Partial<Taste> }) {
  return (
    <FormGrid className="my-0 gap-3">
      <FormField>
        Guitar
        <input
          required
          name="guitar"
          defaultValue={initial.guitar}
          maxLength={80}
        />
      </FormField>
      <FormField>
        Context
        <input
          required
          name="context"
          defaultValue={initial.context}
          maxLength={120}
          placeholder="Quiet rehearsal"
        />
      </FormField>
      <FormField className="sm:col-span-2">
        Reason
        <textarea
          required
          name="reason"
          defaultValue={initial.reason}
          maxLength={300}
          placeholder="What did you hear?"
        />
      </FormField>
    </FormGrid>
  );
}

const tasteFrom = (data: FormData): Taste => ({
  guitar: read(data, 'guitar'),
  context: read(data, 'context'),
  reason: read(data, 'reason'),
});

function Preferences({ state, send }: { state: AuditionState; send: Send }) {
  const { ask, dialog } = useConfirm();
  const entries = [...state.preferences, ...(state.notes ?? [])];
  return (
    <details className="min-w-0 rounded-xl border border-border p-4">
      <summary className="cursor-pointer font-semibold">
        Saved preferences and notes ({entries.length})
      </summary>
      <div className="mt-3 grid min-w-0 gap-3">
        {entries.length === 0 ? (
          <Caption>
            No saved preferences or notes. Voting alone never adds one.
          </Caption>
        ) : (
          <>
            {entries.map((item) => (
              <form
                key={JSON.stringify(item)}
                className={card}
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  send(
                    'text' in item
                      ? {
                          action: 'correct',
                          preference: item.id,
                          text: read(data, 'text'),
                        }
                      : {
                          action: 'correct',
                          preference: item.id,
                          choice: read(data, 'choice'),
                          ...tasteFrom(data),
                        },
                  );
                }}
              >
                {'text' in item ? (
                  <FormField>
                    Note
                    <textarea name="text" required defaultValue={item.text} />
                  </FormField>
                ) : (
                  <>
                    <FormField>
                      Choice
                      <input
                        name="choice"
                        required
                        defaultValue={item.choice}
                      />
                    </FormField>
                    {item.sound?.revision && (
                      <Caption>
                        Saved revision {item.sound.revision.slice(0, 10)}
                      </Caption>
                    )}
                    <TasteFields initial={item} />
                  </>
                )}
                <ActionRow>
                  <Button type="submit" variant="outline">
                    Save correction
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={async () => {
                      if (
                        await ask({
                          title: 'Forget this entry?',
                          confirm: 'Forget entry',
                          destructive: true,
                        })
                      )
                        send({ action: 'forget', preference: item.id });
                    }}
                  >
                    Forget
                  </Button>
                </ActionRow>
              </form>
            ))}
            <ActionRow>
              <Button
                variant="destructive"
                onClick={async () => {
                  if (
                    await ask({
                      title: 'Reset preferences and notes?',
                      body: 'This removes all saved preferences and notes from this device.',
                      confirm: 'Reset all',
                      destructive: true,
                    })
                  )
                    send({ action: 'reset', confirm: true });
                }}
              >
                Reset preferences and notes
              </Button>
            </ActionRow>
          </>
        )}
      </div>
      {dialog}
    </details>
  );
}

function Keep({ comparison, send }: { comparison: Comparison; send: Send }) {
  const { takes, id, vote, kept } = comparison;
  const [label, setLabel] = useState(vote);
  const current = takes.find((t) => t.label === label) ?? takes[0];
  if (kept)
    return (
      <p role="status">
        Saved {kept.name} in Mine. The preview files have been cleared.
      </p>
    );
  if (!current) return null;
  return (
    <form
      className={card}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        send({
          action: 'keep',
          id,
          label: current.label,
          name: read(data, 'name'),
          scenes: data.getAll('scene').map(String),
        });
      }}
    >
      <Title as="h3" size="sm">
        Keep a copy
      </Title>
      <Caption>
        Save the whole preset at its original levels, or tick just the scenes
        you want. The preview files will be cleared.
      </Caption>
      <FormField>
        Take to keep
        <select
          value={current.label}
          onChange={(e) => setLabel(e.target.value)}
        >
          {takes.map((t) => (
            <option key={t.label} value={t.label}>
              {t.label} · {nameOf(t)}
            </option>
          ))}
        </select>
      </FormField>
      <div className="grid min-w-0 gap-2" key={current.label}>
        <FormField>
          New preset name
          <input
            name="name"
            required
            maxLength={64}
            placeholder="My rehearsal sound"
          />
        </FormField>
        {(current.scenes?.length ?? 0) > 0 && (
          <fieldset>
            <legend className="text-sm font-medium">
              Selected scenes (optional)
            </legend>
            {current.scenes?.map((s) => (
              <label
                key={s.id}
                className="flex min-h-touch items-center gap-2 text-sm"
              >
                <input type="checkbox" name="scene" value={s.id} />
                {s.name}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <ActionRow>
        <Button type="submit">Keep in Mine</Button>
      </ActionRow>
    </form>
  );
}

function Vote({ comparison, send }: { comparison: Comparison; send: Send }) {
  const { id, vote } = comparison;
  return (
    <div className="grid min-w-0 gap-2">
      <h3 className="font-semibold">Your choice</h3>
      <ActionRow>
        {['A', 'B', 'C', 'Tie', 'None'].map((label) => (
          <Button
            key={label}
            aria-label={'Choose ' + label}
            aria-pressed={vote === label}
            variant={vote === label ? 'default' : 'outline'}
            onClick={() => send({ action: 'vote', id, label })}
          >
            {label}
          </Button>
        ))}
      </ActionRow>
      <Caption>
        Only this comparison remembers your vote. Reveal the sounds to finish
        voting.
      </Caption>
      <ActionRow>
        <Button onClick={() => send({ action: 'reveal', id })}>
          Reveal sounds
        </Button>
      </ActionRow>
    </div>
  );
}

function settingsFor(take: Take) {
  const d = take.details;
  if (!d) return new Map<string, string>();
  const settings = d.scene_settings;
  const rows: string[][] = [
    ...(d.resources ?? []).map((r) => [
      r.id + ' · ' + r.kind,
      r.sha256.slice(0, 12),
    ]),
    ...(d.captures ?? []).map((c) => [
      c.id,
      [c.profile, c.sha256?.slice(0, 8)].filter(Boolean).join(' · '),
    ]),
    ...(d.effects ?? []).map((e) => [
      e.id,
      [
        e.uri,
        ...Object.entries(e.controls ?? {}).map(([k, v]) => k + ' ' + v),
      ].join(' · '),
    ]),
    ...(d.gains ?? []).map((g) => [g.node + ' gain', g.values.join(' / ')]),
    ...(settings?.gains ?? []).map((g) => [
      g.node + ' · Port ' + g.port,
      String(g.value),
    ]),
    ...(settings?.controls ?? []).map((c) => [
      c.node + ' · ' + c.symbol,
      String(c.value),
    ]),
    ...(settings?.bypass ?? []).map((b) => [
      b.node,
      b.value ? 'Bypassed' : 'Active',
    ]),
    ...(settings?.native_controls ?? []).map((c) => [
      c.node + ' · ' + c.parameter,
      String(c.value),
    ]),
    ...(settings?.native_bypass ?? []).map((b) => [
      b.node + ' · ' + b.block,
      b.value ? 'Bypassed' : 'Active',
    ]),
  ];
  return new Map(rows.map(([name, value]) => [name!, value!]));
}

function Details({ take, original }: { take: Take; original?: Take }) {
  const current = settingsFor(take);
  const base = original && !take.original ? settingsFor(original) : null;
  const rows = base
    ? [...new Set([...base.keys(), ...current.keys()])]
        .filter((key) => base.get(key) !== current.get(key))
        .map((key) => [
          key,
          (base.get(key) ?? 'Absent') + ' → ' + (current.get(key) ?? 'Absent'),
        ])
    : [...current];
  return rows.length > 0 ? (
    <details className="text-sm">
      <summary className="cursor-pointer">
        {base ? 'Changes from original to ' : 'Sound settings for '}
        {take.label}
      </summary>
      <dl className="mt-2 grid min-w-0 gap-1">
        {rows.map(([name, value], i) => (
          <div
            key={i}
            className="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2"
          >
            <dt className="text-muted-foreground">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  ) : null;
}

function Reveal({ comparison, send }: { comparison: Comparison; send: Send }) {
  const { id, passage, takes, vote } = comparison;
  return (
    <>
      <div className="grid min-w-0 gap-2">
        <h3 className="font-semibold">
          {vote ? 'Your choice · ' + vote : 'No vote recorded'}
        </h3>
        {takes.map((t) => (
          <div
            key={t.label}
            className="grid min-w-0 gap-1 rounded-lg border border-border p-3"
          >
            <strong>
              {t.label} · {nameOf(t)}
              {t.original ? ' · Original' : ''}
            </strong>
            {typeof t.raw_lufs === 'number' &&
              typeof t.gain_db === 'number' && (
                <Caption>
                  Original {t.raw_lufs.toFixed(1)} LUFS · Preview{' '}
                  {t.gain_db > 0 ? '+' : ''}
                  {t.gain_db.toFixed(1)} dB
                </Caption>
              )}
            <Details take={t} original={takes.find((take) => take.original)} />
          </div>
        ))}
      </div>
      <Keep comparison={comparison} send={send} />
      {vote && (
        <details className="min-w-0 rounded-xl border border-border p-4">
          <summary className="cursor-pointer font-semibold">
            Remember this choice
          </summary>
          <form
            className="mt-3 grid min-w-0 gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              send({
                action: 'save_preference',
                id,
                ...tasteFrom(new FormData(e.currentTarget)),
              });
            }}
          >
            <Caption>
              Save your vote for {vote} and the reason with your preferences on
              this device.
            </Caption>
            <TasteFields
              initial={{ guitar: passage.guitar, context: passage.passage }}
            />
            <ActionRow>
              <Button type="submit" variant="outline">
                Save preference
              </Button>
            </ActionRow>
          </form>
        </details>
      )}
    </>
  );
}

function Round({
  comparison,
  send,
  load,
  backing,
  locked,
}: {
  comparison: Comparison;
  send: Send;
  load: LoadPreview;
  backing?: BackingPreview;
  locked: boolean;
}) {
  const { id, passage, status, progress, error, takes, revealed, kept, stale } =
    comparison;
  const { ask, dialog } = useConfirm();
  const ready = status === 'ready' && !stale.length;
  return (
    <div className={card}>
      <div>
        <Eyebrow>
          Same DI · {passage.seconds}s from {passage.start}s
        </Eyebrow>
        <Title as="h3" size="sm">
          {passage.passage}
        </Title>
        <Caption>
          {[passage.guitar, passage.pickup, passage.tuning, passage.level].join(
            ' · ',
          )}
        </Caption>
      </div>
      {status === 'rendering' ? (
        <>
          <Caption role="status">Preparing takes · {progress} of 3</Caption>
          <progress
            value={progress}
            max={3}
            aria-label="Takes ready"
            className="w-full"
          />
          <ActionRow>
            <Button
              variant="outline"
              onClick={() => send({ action: 'cancel', id })}
            >
              Cancel rendering
            </Button>
          </ActionRow>
        </>
      ) : (
        <>
          {ready || kept ? (
            <>
              {!locked && !kept && (
                <AuditionPlayer
                  takes={takes}
                  load={load}
                  seconds={passage.seconds}
                  backing={revealed ? backing : undefined}
                />
              )}
              {revealed ? (
                <>
                  <ToneExplorer takes={takes} />
                  <Reveal comparison={comparison} send={send} />
                </>
              ) : (
                <Vote comparison={comparison} send={send} />
              )}
            </>
          ) : (
            <>
              {stale.length ? (
                <Caption role="alert">
                  The saved inputs for {stale.join(', ')} changed. Prepare the
                  takes again before listening.
                </Caption>
              ) : (
                <Caption role="alert">
                  {error ||
                    (status === 'cancelled'
                      ? 'Rendering cancelled.'
                      : 'Could not prepare the takes.')}
                </Caption>
              )}
            </>
          )}
          {comparison.experiment && (
            <Caption>
              Experiment · round{' '}
              {comparison.experiment.rounds -
                comparison.experiment.remaining_rounds}{' '}
              of {comparison.experiment.rounds}
            </Caption>
          )}
          <ActionRow>
            {comparison.experiment &&
              (status === 'failed' || status === 'cancelled') && (
                <Button
                  variant="outline"
                  onClick={() => send({ action: 'resume', id })}
                >
                  Resume experiment
                </Button>
              )}
            {comparison.experiment &&
              comparison.experiment.remaining_rounds > 0 &&
              revealed &&
              comparison.vote &&
              (ready || kept) && (
                <Button
                  variant="outline"
                  onClick={async () => {
                    if (
                      await ask({
                        title: 'Move to the next round?',
                        body: 'Keep the result in the shortlist and replace these previews.',
                        confirm: 'Next round',
                      })
                    )
                      send({ action: 'next', id });
                  }}
                >
                  Next round
                </Button>
              )}
            {!comparison.experiment && !kept && (
              <Button
                variant="outline"
                onClick={async () => {
                  if (
                    (!ready && !comparison.vote) ||
                    (await ask({
                      title: 'Prepare the takes again?',
                      body: 'This shuffles the letters and replaces the current vote and previews.',
                      confirm: 'Prepare again',
                    }))
                  )
                    send({ action: 'retry', id });
                }}
              >
                Prepare again
              </Button>
            )}
            <Button
              variant="destructive"
              onClick={async () => {
                if (
                  await ask({
                    title: 'Discard this comparison?',
                    body: 'Remove the vote and previews. Your recordings, saved presets and saved preferences stay on this device.',
                    confirm: 'Discard comparison',
                    destructive: true,
                  })
                )
                  send({ action: 'discard', id });
              }}
            >
              Discard comparison
            </Button>
          </ActionRow>
        </>
      )}
      {dialog}
    </div>
  );
}

export function Audition({
  state,
  send,
  load,
  backing,
  busy = false,
  locked = false,
}: {
  state: AuditionState;
  send: Send;
  load: LoadPreview;
  backing?: BackingPreview;
  busy?: boolean;
  locked?: boolean;
}) {
  const comparison = state.comparison;
  return (
    <fieldset
      disabled={locked}
      aria-busy={busy}
      aria-label="Blind audition"
      className="grid min-w-0 gap-3 [overflow-wrap:anywhere]"
    >
      {comparison ? (
        <Round
          key={comparison.id}
          comparison={comparison}
          send={send}
          load={load}
          backing={backing}
          locked={locked}
        />
      ) : (
        <Setup state={state} send={send} />
      )}
      {(!comparison || comparison.revealed) && (
        <Preferences state={state} send={send} />
      )}
    </fieldset>
  );
}
