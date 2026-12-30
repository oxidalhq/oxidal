// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { publishBankLoading } from '../../lib/bankLoadingFeed';
import { useRigChangeTools } from './RigChanges';
import { RigHeader } from './RigHeader';
import { confirmLeavingEdits } from './unsavedGuard';
import type { RigViewProps } from './useMixedRigSession';

vi.mock('../../RigPresetSelector', () => ({ RigPresetSelector: () => null }));
vi.mock('../stage/StageControls', () => ({ StageControls: () => null }));
vi.mock('../../TunerButton', () => ({ TunerButton: () => null }));
vi.mock('./RigHeaderDuplicate', () => ({ RigHeaderDuplicate: () => null }));

afterEach(cleanup);

function props(
  over: {
    undo?: string | null;
    redo?: string | null;
    drafts?: number;
    stepping?: -1 | 1 | null;
  } = {},
) {
  const stepHistory = vi.fn();
  const setStepping = vi.fn();
  const view = {
    rig: {
      actionsOpen: false,
      setActionsOpen: vi.fn(),
      busy: false,
      connected: true,
      copyOnEdit: null,
      discarding: null,
      edit: null,
      editing: false,
      eqBusy: false,
      matching: { manifest: { name: 'Lead' } },
      picker: null,
      canRedo: !!over.redo,
      canUndo: !!over.undo,
      revision: 'r2',
      setStepping,
      stepHistory,
      stepping: over.stepping ?? null,
      switching: false,
      unsaved: null,
    },
    vm: {
      changed: false,
      disabled: false,
      draftCount: over.drafts ?? 0,
      performSwitching: false,
      running: true,
      state: { phase: 'running', device_owned: true },
    },
  } as unknown as RigViewProps;
  return { view, stepHistory, setStepping };
}

function ChangesList(view: RigViewProps) {
  return useRigChangeTools(view).list;
}

it('keeps Undo and Redo in the slimbar list', () => {
  const { view, stepHistory } = props({ undo: 'r1' });
  render(<ChangesList {...view} />);
  const undo = screen.getByRole('button', { name: 'Undo edit' });
  const redo = screen.getByRole('button', { name: 'Redo edit' });
  expect(undo).toBeEnabled();
  expect(redo).toBeDisabled();
  fireEvent.click(undo);
  expect(stepHistory).toHaveBeenCalledWith(-1);
});

it('keeps current preset edit actions out of the capsule menu', () => {
  const { view } = props({ undo: 'r1' });
  render(<RigHeader {...view} rig={{ ...view.rig, actionsOpen: true }} />);
  const menu = within(screen.getByRole('dialog', { name: 'Preset actions' }));
  expect(menu.queryByRole('button', { name: /Undo|Redo|Discard/ })).toBeNull();
});

it('waits for scene updates to be saved or discarded first', () => {
  const { view } = props({ undo: 'r1', redo: 'r3', drafts: 1 });
  render(<ChangesList {...view} />);
  expect(screen.getByRole('button', { name: 'Undo edit' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Redo edit' })).toBeDisabled();
  expect(
    screen.getByText('Save or discard your scene updates first.'),
  ).toBeVisible();
});

it('steps with Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z, but not while typing', () => {
  const { view, stepHistory } = props({ undo: 'r1', redo: 'r3' });
  render(
    <>
      <RigHeader {...view} />
      <input aria-label="Preset name" />
    </>,
  );
  fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
  expect(stepHistory).toHaveBeenLastCalledWith(-1);
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, shiftKey: true });
  expect(stepHistory).toHaveBeenLastCalledWith(1);
  stepHistory.mockClear();
  fireEvent.keyDown(screen.getByLabelText('Preset name'), {
    key: 'z',
    metaKey: true,
  });
  expect(stepHistory).not.toHaveBeenCalled();
});

it('ignores the keys when there is nothing to step to', () => {
  const { view, stepHistory } = props();
  render(<RigHeader {...view} />);
  fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
  expect(stepHistory).not.toHaveBeenCalled();
});

it('asks before an Undo drops changes that are not saved', () => {
  const { view, stepHistory, setStepping } = props({
    undo: 'r1',
    stepping: -1,
  });
  render(<RigHeader {...view} />);
  const confirm = screen.getByRole('dialog', { name: 'Undo the last change?' });
  expect(confirm).toHaveTextContent('Lead has changes that are not saved.');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Undo' }));
  expect(stepHistory).toHaveBeenCalledWith(-1, true);
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  expect(setStepping).toHaveBeenCalledWith(null);
});

it('invalidates a reviewed discard when another viewer edits the same preset', () => {
  const { view } = props();
  const command = vi.fn();
  const updated = (revision: number): RigViewProps => ({
    rig: {
      ...view.rig,
      command,
      discardOpening: { ...view.vm.state, session: 'server', revision: 2 },
    },
    vm: {
      ...view.vm,
      changed: true,
      state: { ...view.vm.state, session: 'server', revision },
    },
  });
  const header = render(<RigHeader {...updated(2)} />);
  const reload = screen.getByRole('button', {
    name: 'Discard edits and reload',
  });
  expect(reload).toBeEnabled();
  header.rerender(<RigHeader {...updated(3)} />);
  expect(reload).toBeDisabled();
  expect(screen.getByText(/Reopen Discard/)).toBeVisible();
  fireEvent.click(reload);
  expect(command).not.toHaveBeenCalled();
});

it('lets the Library open a preset after only a scene change', async () => {
  const { view } = props();
  const playing = (matches_saved_scene: boolean): RigViewProps => ({
    rig: view.rig,
    vm: {
      ...view.vm,
      changed: true,
      state: {
        ...view.vm.state,
        control: { ...view.vm.state.control!, matches_saved_scene },
      },
    },
  });
  const header = render(<RigHeader {...playing(true)} />);
  await expect(confirmLeavingEdits('Clean')).resolves.toBe(true);
  header.rerender(<RigHeader {...playing(false)} />);
  act(() => void confirmLeavingEdits('Clean'));
  expect(screen.getByRole('dialog')).toHaveTextContent(/unsaved|not saved/i);
});

it('asks before leaving a preset with an edit kept in another scene', () => {
  const { view } = props({ drafts: 1 });
  render(<RigHeader {...view} />);
  act(() => void confirmLeavingEdits('Clean'));
  expect(screen.getByRole('dialog')).toHaveTextContent(/unsaved|not saved/i);
});

it('separates audio confirmation from loading a Classic graph', () => {
  const { view } = props();
  const rig = { ...view.rig, matching: null };
  const { rerender } = render(
    <RigHeader {...view} rig={{ ...rig, awaitingControl: true }} />,
  );
  expect(screen.getByText('Waiting for preset confirmation…')).toBeVisible();
  expect(screen.queryByText(/Audio running/)).toBeNull();
  rerender(<RigHeader {...view} rig={rig} />);
  expect(screen.getByText(/Audio running · Loading signal path/)).toBeVisible();
  rerender(<RigHeader {...view} />);
  expect(screen.queryByText(/Loading signal path/)).toBeNull();
});

it('uses the saved Library name in a switch warning when the embedded name differs', () => {
  const { view } = props();
  const discarding = {
    kind: 'tone3000',
    id: 'other',
    owned: false,
    origin: 'tone3000',
    name: 'Clean',
  } as const;
  render(
    <RigHeader
      {...view}
      rig={{ ...view.rig, displayName: 'Saved Lead', discarding }}
    />,
  );
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Saved Lead has unsaved changes. Opening Clean',
  );
});

it.each([true, false])(
  'counts the presets while a bank loads (Focus: %s)',
  (focus) => {
    const { view } = props();
    const record = {
      state: 'preparing',
      ready: 8,
      total: 33,
      elapsed_ms: 900,
      current: 'b',
      presets: [{ revision: 'b', name: 'Blue Hammer', state: 'preparing' }],
    };
    const show = (phase: string) => (
      <RigHeader
        {...view}
        focus={focus}
        vm={
          {
            ...view.vm,
            performSwitching: true,
            state: { ...view.vm.state, phase },
          } as typeof view.vm
        }
      />
    );
    publishBankLoading(record);
    const { rerender } = render(show('starting'));
    try {
      expect(screen.getByText('Preparing 8/33')).toBeVisible();
      expect(screen.getByText('Blue Hammer')).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Gapless Bank details' }),
      ).toBeEnabled();
      // The bank failed and its active preset starts alone.
      act(() => publishBankLoading({ ...record, state: 'failed' }));
      expect(screen.getByText('Starting only the active preset')).toBeVisible();
      // Moving on to another preset is not that failure.
      rerender(show('running'));
      expect(screen.queryByText('Starting only the active preset')).toBeNull();
    } finally {
      act(() => publishBankLoading(null));
    }
  },
);

it('centres the Focus switch indicator without the Classic card', () => {
  const { view } = props();
  render(
    <RigHeader {...view} focus vm={{ ...view.vm, performSwitching: true }} />,
  );
  const status = screen.getByText('Waiting for the audio engine…');
  expect(status.closest('[data-rig-switching]')).toHaveClass(
    'fixed',
    'inset-0',
    'place-items-center',
    'pointer-events-none',
  );
});
