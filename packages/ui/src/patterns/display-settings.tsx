// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { ReactNode } from 'react';

import { Button } from '../components/ui/button';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import { Switch } from '../components/ui/switch';
import type { ScreenAwake } from '../lib/screen-awake';
import { ScreenAwakeOptions } from './screen-awake';
import { SettingGroup, SettingRow } from './settings-page';

/**
 * Approved Display settings, controlled by the browser session owner.
 * @see docs/interface.md
 */
export function DisplaySettings({
  mode,
  onModeChange,
  status,
  onStatusChange,
  awake,
  fullscreen,
  fullscreenSupported = true,
  fullscreenError,
  onToggleFullscreen,
  keepMenuOpen,
  onKeepMenuOpenChange,
  help,
}: {
  mode: string;
  onModeChange: (mode: string) => void;
  status: 'simple' | 'detailed';
  onStatusChange: (status: 'simple' | 'detailed') => void;
  awake: ScreenAwake;
  fullscreen: boolean;
  fullscreenSupported?: boolean;
  fullscreenError?: string;
  onToggleFullscreen: () => void;
  /** The floating capsule: keep it open while playing instead of folding it into the bubble. */
  keepMenuOpen?: boolean;
  onKeepMenuOpenChange?: (keep: boolean) => void;
  help?: ReactNode;
}) {
  return (
    <>
      <SettingGroup title="Look">
        <SettingRow
          label="Display mode"
          caption="Night for the stage, Sunlight outdoors, E-paper on BOOX."
          stacked
        >
          <SegmentedControl
            value={mode}
            onValueChange={onModeChange}
            aria-label="Display mode"
            className="w-full"
          >
            <Segment value="default">Default</Segment>
            <Segment value="stage">Night</Segment>
            <Segment value="sunlight">Sunlight</Segment>
            <Segment value="epaper">E-paper</Segment>
          </SegmentedControl>
        </SettingRow>
        {onKeepMenuOpenChange && (
          <SettingRow
            id="keep-menu-open"
            label="Keep the menu open while playing"
            caption="Off: the menu folds into a small bubble a few seconds after you start playing, and comes back when you reach for it."
          >
            <Switch
              id="keep-menu-open"
              checked={!!keepMenuOpen}
              onCheckedChange={onKeepMenuOpenChange}
            />
          </SettingRow>
        )}
      </SettingGroup>
      <SettingGroup title="Device status">
        <SettingRow
          label="Status at the top"
          caption={
            status === 'simple'
              ? 'A light in the menu only when something needs attention; open the menu for the word and the numbers.'
              : 'The light and its word stay in the menu: All good, Busy, Near its limit, Dropouts or Running hot. Tap it for the numbers.'
          }
          stacked
        >
          <SegmentedControl
            value={status}
            onValueChange={(value) =>
              onStatusChange(value === 'detailed' ? 'detailed' : 'simple')
            }
            aria-label="Status at the top"
            className="w-full"
          >
            <Segment value="simple">Simple</Segment>
            <Segment value="detailed">Detailed</Segment>
          </SegmentedControl>
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Screen">
        <SettingRow label="Keep screen awake" stacked>
          <ScreenAwakeOptions awake={awake} />
        </SettingRow>
        <SettingRow label="Fullscreen">
          <Button
            size="sm"
            variant="outline"
            disabled={!fullscreenSupported}
            onClick={onToggleFullscreen}
          >
            {fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          </Button>
        </SettingRow>
        {!fullscreenSupported && (
          <p className="my-2 text-sm text-muted-foreground">
            This browser has no full screen. Add Oxidal to the Home Screen from
            the browser’s Share or menu button, then open it from there to hide
            the address bar.
          </p>
        )}
        {fullscreenError && (
          <p role="alert" className="my-2 text-sm text-destructive">
            {fullscreenError}
          </p>
        )}
      </SettingGroup>
      {help}
    </>
  );
}
