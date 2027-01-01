// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Eye, EyeSlash } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import { Button } from '../components/ui/button';
import { Description } from '../components/ui/text';
import { SettingGroup, SettingRow } from './settings-page';

/** A shown password hides itself again, in case the screen is left open. */
const HIDE_AFTER = 30_000;

/** A password the device holds. It is read only when the player asks for it. */
function SavedSecret({
  label,
  caption,
  name,
  reveal,
}: {
  label: string;
  caption?: string;
  /** Whose password it is, for the button's name. */
  name: string;
  reveal: () => Promise<string>;
}) {
  const [secret, setSecret] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState('');
  const shown = secret !== null;
  useEffect(() => {
    if (!shown) return;
    const hide = () => setSecret(null);
    const away = () => document.hidden && hide();
    const timer = setTimeout(hide, HIDE_AFTER);
    document.addEventListener('visibilitychange', away);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', away);
    };
  }, [shown]);
  const toggle = async () => {
    if (shown) return setSecret(null);
    setReading(true);
    setProblem('');
    try {
      setSecret(await reveal());
    } catch (error) {
      // The device's own reason, such as a network without a password.
      setProblem(
        error instanceof Error && error.message
          ? error.message
          : 'Oxidal could not read it. Press Show to try again.',
      );
    } finally {
      setReading(false);
    }
  };
  return (
    <SettingRow
      label={label}
      caption={problem ? <span role="alert">{problem}</span> : caption}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span
          className="min-w-0 font-mono text-sm break-all select-all"
          aria-live="polite"
        >
          {shown ? secret : <span aria-label="Hidden">••••••••</span>}
        </span>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          aria-label={`${shown ? 'Hide' : 'Show'} the password for ${name}`}
          aria-pressed={shown}
          disabled={reading}
          onClick={() => void toggle()}
        >
          {shown ? <EyeSlash aria-hidden="true" /> : <Eye aria-hidden="true" />}
          {shown ? 'Hide' : 'Show'}
        </Button>
      </span>
    </SettingRow>
  );
}

/**
 * Settings › Network: what another phone or laptop needs to join the Wi-Fi and
 * sign in. Every password starts hidden.
 * @see docs/device-service.md
 */
export function SignInDetails({
  networks,
  username,
  signIn,
}: {
  /** The hotspot and the saved Wi-Fi networks. */
  networks: readonly {
    id: string;
    name: string;
    hotspot?: boolean;
    reveal: () => Promise<string>;
  }[];
  username: string;
  /** Absent when the device keeps the password only as a one-way code. */
  signIn?: () => Promise<string>;
}) {
  return (
    <SettingGroup title="Passwords">
      <Description className="mb-1">
        Use these to connect another phone or laptop. A shown password hides
        after 30 seconds. You can show it again any time.
      </Description>
      {networks.map((network) => (
        <SavedSecret
          key={network.id}
          label={network.name}
          caption={network.hotspot ? "Oxidal's hotspot" : 'Wi-Fi'}
          name={network.name}
          reveal={network.reveal}
        />
      ))}
      <SettingRow label="Username" caption="To open Oxidal in a browser">
        <span className="font-mono text-sm select-all">{username}</span>
      </SettingRow>
      {signIn ? (
        <SavedSecret
          label="Password"
          caption="To open Oxidal in a browser"
          name="signing in"
          reveal={signIn}
        />
      ) : (
        <SettingRow
          label="Password"
          caption="This device keeps it only in a form nobody can read back. Look in access.txt, in the folder from when you made the card."
        >
          <span className="text-sm text-muted-foreground">Cannot be shown</span>
        </SettingRow>
      )}
    </SettingGroup>
  );
}
