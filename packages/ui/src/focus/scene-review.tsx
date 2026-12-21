// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '../components/ui/dialog';
import { ScenePicker } from './performance';
import { describe, sceneDelta, sceneEdits } from './scene-delta';
import type { Preset } from './session-model';
import type { Session } from './use-rig-history';

export function SceneNotes({ session: s }: { session: Session }) {
  const notes = sceneEdits(s);
  if (!notes.length)
    return s.saved.scenes !== s.sound.scenes ? (
      <p>Scene settings changed</p>
    ) : null;
  return (
    <ul className="divide-y text-sm">
      {notes.map((note, i) => (
        <li key={i} className="py-2">
          {note}
        </li>
      ))}
    </ul>
  );
}
export function Scope({ session: s }: { session: Session }) {
  const [warn, warning] = useState(false);
  if (!s.scene) return null;
  const names = s.sound.scenes
    .filter(
      (m) => Object.keys(m.values ?? {}).length || Object.keys(m.on).length,
    )
    .map((m) => m.name);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="rf-scope"
        disabled={s.compare}
        aria-label={
          'Edit scope · ' + (s.local ? s.scene.name + ' only' : 'Whole preset')
        }
        onClick={() =>
          s.local && names.length ? warning(true) : s.setLocal(!s.local)
        }
      >
        {s.local ? s.scene.name + ' only' : 'Whole preset'}
      </Button>
      <Dialog open={warn} onOpenChange={warning}>
        <DialogContent>
          <DialogHeader
            title="Edit the whole preset?"
            description="Changing a parameter or bypass replaces its scene overrides. Other values stay as they are."
          />
          <DialogBody>
            <p>Scenes with overrides</p>
            <p className="text-sm text-muted-foreground">{names.join(' · ')}</p>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => warning(false)}>
              Keep scene edits
            </Button>
            <Button
              onClick={() => {
                s.setLocal(false);
                warning(false);
              }}
            >
              Edit whole preset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
export function SceneReview({
  session: s,
  preview,
  setPreview,
  close,
  perform,
  reveal,
}: {
  session: Session;
  preview: string | null;
  setPreview: (id: string | null) => void;
  close: () => void;
  perform: boolean;
  reveal: (id: string) => void;
}) {
  const target = s.sound.scenes.find((m) => m.id === preview);
  const changes = target ? sceneDelta(s, target.id) : [];
  const other = s.sound.scenes.find((m) => m.id !== s.scene?.id);
  function recall(id: string) {
    s.recall(id);
    close();
  }
  return (
    <>
      {!perform && other && !s.compare && (
        <div className="mb-3 flex items-center justify-between gap-2 text-sm">
          <span>
            {target ? 'Playing · ' + s.scene?.name : 'Recall a scene'}
          </span>
          <Button
            size="sm"
            variant="outline"
            aria-pressed={!!target}
            onClick={() => setPreview(target ? null : other.id)}
          >
            {target ? 'Exit preview' : 'Preview changes'}
          </Button>
        </div>
      )}
      <ScenePicker
        scenes={s.sound.scenes.map((m) => m.name)}
        current={s.sound.scenes.indexOf(target ?? s.scene!)}
        recall={(i) => {
          const id = s.sound.scenes[i]!.id;
          if (target) setPreview(id);
          else recall(id);
        }}
      />
      {target && (
        <div className="mt-4 grid gap-2 border-t pt-3">
          <h3 className="text-base font-semibold">
            {s.scene?.name} → {target.name}
          </h3>
          {!changes.length && <p>No block changes</p>}
          {changes.map((c, i) =>
            'block' in c ? (
              <Button
                key={i}
                variant="ghost"
                className="h-auto justify-start text-left whitespace-normal"
                onClick={() => reveal(c.block)}
              >
                {describe(c)}
              </Button>
            ) : (
              <p key={i}>{describe(c)}</p>
            ),
          )}
          <Button onClick={() => recall(target.id)}>
            Recall {target.name}
          </Button>
        </div>
      )}
    </>
  );
}
export function LeavePreset({
  session: s,
  preset,
  next,
  cancel,
  go,
  locked,
}: {
  session: Session;
  preset: Preset;
  next: Preset;
  cancel: () => void;
  go: () => void;
  locked: boolean;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent>
        <DialogHeader
          title={'Open ' + next.name + '?'}
          description={'You have unsaved changes in ' + preset.name + '.'}
        />
        <DialogBody>
          <SceneNotes session={s} />
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={cancel}>
            Keep editing
          </Button>
          <Button variant="ghost" className="text-destructive" onClick={go}>
            Discard and open
          </Button>
          <Button
            disabled={locked}
            onClick={() => {
              s.commit();
              go();
            }}
          >
            Save &amp; open
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
