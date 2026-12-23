// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  Check,
  Eye,
  EyeSlash,
  Lock,
  WifiHigh,
  WifiLow,
  WifiMedium,
} from '@phosphor-icons/react';
import { useId, useState } from 'react';

import { Button } from '../components/ui/button';
import { List, ListRow } from '../components/ui/list-row';
import { Progress } from '../components/ui/states';
import { Caption } from '../components/ui/text';
import type { WifiNetwork } from './network-settings';
import { SettingNotice } from './settings-page';
import { SetupHeading } from './setup';

/** Where the player is in joining a network. */
export type WifiSetupStage =
  | { step: 'choose'; error?: string }
  /** An empty name is a hidden network: the player types it. */
  | { step: 'password'; ssid: string }
  | { step: 'move'; ssid: string; secondsLeft: number }
  | { step: 'done'; ssid: string }
  /** Another program on this device manages Wi-Fi, or it has none. */
  | { step: 'unavailable' };

const signal = (strength: number) =>
  strength >= 3 ? (
    <WifiHigh aria-label="Strong signal" className="size-6 shrink-0" />
  ) : strength === 2 ? (
    <WifiMedium aria-label="Medium signal" className="size-6 shrink-0" />
  ) : (
    <WifiLow aria-label="Weak signal" className="size-6 shrink-0" />
  );

/**
 * Setup step: put Oxidal on a Wi-Fi network, one question at a time. Choose
 * the network, type its password, move this phone or computer to the same
 * network, done. The setup screen around it owns Back and Skip.
 */
export function WifiSetup({
  stage,
  networks,
  totalSeconds = 90,
  busy = false,
  onChoose,
  onJoin,
  onScan,
  onKeep,
  onOther,
}: {
  stage: WifiSetupStage;
  networks: WifiNetwork[];
  totalSeconds?: number;
  busy?: boolean;
  onChoose: (network: WifiNetwork) => void;
  onJoin: (ssid: string, password: string) => void;
  onScan: () => void;
  onKeep: () => void;
  /** Type the name of a hidden network. */
  onOther: () => void;
}) {
  if (stage.step === 'password')
    return (
      <Password
        key={stage.ssid}
        ssid={stage.ssid}
        busy={busy}
        onJoin={onJoin}
      />
    );
  if (stage.step === 'move')
    return (
      <>
        <SetupHeading
          key="move"
          title={`Now join ${stage.ssid} here`}
          text="Oxidal has moved to that network. This phone or computer has to follow it."
        />
        <ol className="m-0 grid list-decimal gap-2 pl-6 text-base">
          <li>Open Wi-Fi settings on this phone or computer.</li>
          <li>
            Join <strong>{stage.ssid}</strong>.
          </li>
          <li>
            Come back to this page, or open <strong>oxidal.local</strong>, and
            press <strong>It works</strong>.
          </li>
        </ol>
        <Button className="justify-self-start" disabled={busy} onClick={onKeep}>
          It works
        </Button>
        <div className="grid gap-1.5">
          <Progress
            value={(stage.secondsLeft / totalSeconds) * 100}
            label="Time left to finish"
          />
          <Caption role="timer" aria-live="off">
            {stage.secondsLeft} seconds left. If you do nothing, Oxidal goes
            back to how it was, so you cannot lock yourself out.
          </Caption>
        </div>
      </>
    );
  if (stage.step === 'unavailable')
    return (
      <SetupHeading
        key="unavailable"
        title="Wi-Fi is set up outside Oxidal"
        text="Oxidal cannot change Wi-Fi on this device. Use the device's own network settings if you need to, then continue."
      />
    );
  if (stage.step === 'done')
    return (
      <SetupHeading
        key="done"
        title={`Oxidal is on ${stage.ssid}`}
        text="Open oxidal.local from any phone or computer on this network."
      />
    );
  return (
    <>
      <SetupHeading
        key="choose"
        title="Choose your Wi-Fi"
        text="Your phone can then find Oxidal, and downloads work."
      />
      {stage.error && (
        <SettingNotice tone="error" className="border-b-0">
          {stage.error}
        </SettingNotice>
      )}
      {networks.length === 0 ? (
        <Caption>
          No networks found. Move closer to your router and scan again.
        </Caption>
      ) : (
        <List aria-label="Networks">
          {networks.map((network) => (
            <ListRow
              key={`${network.ssid}-${network.secured}`}
              className="px-0"
              leading={signal(network.strength)}
              title={network.ssid}
              caption={
                network.connected
                  ? 'Connected'
                  : (network.reason ??
                    (network.savedId
                      ? 'Saved'
                      : network.secured
                        ? undefined
                        : 'No password'))
              }
              trailing={
                <>
                  {network.secured && (
                    <Lock
                      aria-label="Needs a password"
                      className="size-4 text-muted-foreground"
                    />
                  )}
                  {network.connected ? (
                    <Check aria-hidden="true" className="size-5" />
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || network.joinDisabled}
                      aria-label={`Join ${network.ssid}`}
                      onClick={() => onChoose(network)}
                    >
                      Join
                    </Button>
                  )}
                </>
              }
            />
          ))}
        </List>
      )}
      <span className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={onScan}>
          {busy ? 'Scanning…' : 'Scan again'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onOther}>
          My network is hidden
        </Button>
      </span>
    </>
  );
}

const field =
  'min-h-touch w-full min-w-0 rounded-md border border-input bg-background px-3 text-base';

function Password({
  ssid,
  busy,
  onJoin,
}: {
  ssid: string;
  busy: boolean;
  onJoin: (ssid: string, password: string) => void;
}) {
  const id = useId();
  const [name, setName] = useState(ssid);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  return (
    <form
      className="grid gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        onJoin(name, password);
        setPassword('');
      }}
    >
      <SetupHeading
        title={ssid ? `Password for ${ssid}` : 'Join a hidden network'}
        text="Use the same password as on your other devices. It stays on Oxidal."
      />
      {!ssid && (
        <label className="grid gap-1 text-sm">
          Wi-Fi name
          <input
            className={field}
            value={name}
            maxLength={32}
            autoComplete="off"
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      )}
      <div className="grid gap-1 text-sm">
        <label htmlFor={id}>Wi-Fi password</label>
        <span className="flex min-w-0 gap-2">
          <input
            id={id}
            className={field}
            type={shown ? 'text' : 'password'}
            autoComplete="off"
            minLength={8}
            maxLength={63}
            required
            value={password}
            aria-describedby={`${id}-note`}
            onChange={(event) => setPassword(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={shown ? 'Hide password' : 'Show password'}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
          >
            {shown ? (
              <EyeSlash aria-hidden="true" />
            ) : (
              <Eye aria-hidden="true" />
            )}
          </Button>
        </span>
        <Caption id={`${id}-note`}>At least 8 characters.</Caption>
      </div>
      <Button
        type="submit"
        className="justify-self-start"
        disabled={busy || !name || password.length < 8}
      >
        Join
      </Button>
    </form>
  );
}
