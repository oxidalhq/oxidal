// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';

export function SceneNote({
  name,
  factory,
  read,
  save,
  close,
}: {
  name: string;
  factory?: string;
  read: () => Promise<{ text?: string; revision: string }>;
  save: (expected: string, text?: string) => Promise<void>;
  close: () => void;
}) {
  const [original, setOriginal] = useState<{
    text?: string;
    revision: string;
  }>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    setError('');
    try {
      const note = await read();
      setOriginal(note);
      setDraft(note.text ?? factory ?? '');
    } catch (cause) {
      setError(String((cause as Error).message));
    }
  }
  async function submit(text?: string) {
    if (!original || busy) return;
    setBusy(true);
    setError('');
    try {
      await save(original.revision, text);
      close();
    } catch (cause) {
      setError(String((cause as Error).message));
      setBusy(false);
    }
  }
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <SheetContent onOpenAutoFocus={() => void load()}>
        <SheetHeader
          title={'Scene note · ' + name}
          description="Shown under the scene name in Gig Mode. Saved on this device for all versions of this preset."
        />
        <SheetBody>
          {original ? (
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (draft.trim())
                  void submit(
                    draft.trim() === factory ? undefined : draft.trim(),
                  );
              }}
            >
              <label className="grid gap-1">
                <strong>Playing note</strong>
                <input
                  className="min-h-touch w-full rounded-md border border-input bg-background px-3"
                  maxLength={80}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  disabled={busy}
                  placeholder="Pickup, technique or song cue"
                />
                <span className="text-right text-sm text-muted-foreground">
                  {draft.length}/80
                </span>
              </label>
              {factory && (
                <p className="text-sm text-muted-foreground">
                  Factory cue · {factory}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  disabled={
                    busy ||
                    !draft.trim() ||
                    draft.trim() === (original.text ?? factory)
                  }
                >
                  Save note
                </Button>
                {original.text && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void submit()}
                  >
                    {factory ? 'Restore factory cue' : 'Remove note'}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={close}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : !error ? (
            <p role="status">Loading note…</p>
          ) : (
            <Button onClick={() => void load()}>Try again</Button>
          )}
          {error && <p role="alert">{error}</p>}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
