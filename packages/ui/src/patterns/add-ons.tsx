// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { DownloadSimple } from '@phosphor-icons/react';
import { type ReactNode, useState } from 'react';

import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '../components/ui/dialog';
import { Progress } from '../components/ui/states';
import { Caption } from '../components/ui/text';
import { SettingGroup, SettingNotice, SettingRow } from './settings-page';
import { SetupHeading } from './setup';

const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)}\u00a0MB`;

/** One stem-splitting model the player can download. */
export type StemModel = {
  mode: 'four' | 'six';
  bytes: number;
  installed: boolean;
  /** Downloaded from this page, so it can be removed here. */
  removable: boolean;
};

// The revision and model names match crates/oxidal-api/src/split_models.rs.
const modelSource = 'https://huggingface.co/HRSadeghi/demucs-onnx';
const revision = '9128f6ee0f1b8e333b5b8d12613aefb3bebc249a';
const MODELS = {
  four: {
    file: 'htdemucs.onnx',
    label: 'Four stems',
    parts: 'Vocals, drums, bass and other',
  },
  six: {
    file: 'htdemucs_6s.onnx',
    label: 'Six stems',
    parts: 'Vocals, drums, bass, guitar, piano and other',
  },
} as const;

/**
 * Stem splitting ships with Oxidal, but its models do not: the publisher
 * limits how they may be used. One click downloads a model from the
 * publisher, after the player has seen those terms.
 */
export function StemSplittingSetup({
  programInstalled,
  models,
  download,
  error,
  disabled = false,
  onInstall,
  onRemove,
}: {
  programInstalled: boolean;
  models: StemModel[];
  download?: { mode: StemModel['mode']; done: number; total: number };
  error?: string;
  disabled?: boolean;
  onInstall: (mode: StemModel['mode']) => void;
  /** Also cancels a running download. */
  onRemove: (mode: StemModel['mode']) => void;
}) {
  const [asking, setAsking] = useState<StemModel | null>(null);
  const [accepted, setAccepted] = useState(false);
  const close = () => {
    setAsking(null);
    setAccepted(false);
  };
  return (
    <SettingGroup title="Stem splitting">
      <Caption className="mb-2 max-w-prose text-xs">
        Optional. One model is enough to split songs on this device.{' '}
        <a
          href="https://github.com/facebookresearch/demucs"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          Demucs on GitHub
        </a>
        {' · '}
        <a
          href={modelSource + '#licence'}
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          HRSadeghi’s model card and terms
        </a>
      </Caption>
      {!programInstalled && (
        <SettingNotice tone="warning">
          The splitter program is missing from this installation, so models
          cannot be used yet.
        </SettingNotice>
      )}
      {error && <SettingNotice tone="error">{error}</SettingNotice>}
      {models.map((model) => {
        const { label, parts, file } = MODELS[model.mode];
        const running = download?.mode === model.mode ? download : undefined;
        return (
          <SettingRow
            key={model.mode}
            label={label}
            caption={
              <>
                {parts} · {megabytes(model.bytes)}
                <a
                  href={`${modelSource}/blob/${revision}/${file}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block w-fit break-all underline"
                >
                  {file} on Hugging Face · {revision.slice(0, 7)}
                </a>
              </>
            }
          >
            {running ? (
              <span className="flex w-full items-center gap-3 sm:w-72">
                <span role="status" className="grid min-w-0 flex-1 gap-1">
                  <Caption as="span" className="text-xs">
                    {megabytes(running.done)} of {megabytes(running.total)}
                  </Caption>
                  <Progress
                    value={Math.round((running.done / running.total) * 100)}
                    label={`Downloading ${label}`}
                  />
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Cancel ${label} download`}
                  onClick={() => onRemove(model.mode)}
                >
                  Cancel
                </Button>
              </span>
            ) : model.installed ? (
              <span className="flex items-center gap-2">
                <Caption as="span">Installed</Caption>
                {model.removable && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`Remove ${label}`}
                    onClick={() => onRemove(model.mode)}
                  >
                    Remove
                  </Button>
                )}
              </span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={disabled || !programInstalled || Boolean(download)}
                aria-label={`Install ${label}`}
                onClick={() => setAsking(model)}
              >
                <DownloadSimple aria-hidden="true" /> Install
              </Button>
            )}
          </SettingRow>
        );
      })}
      <Dialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        {asking && (
          <DialogContent>
            <DialogHeader
              title={`Install ${MODELS[asking.mode].label}?`}
              description={`Downloads ${megabytes(asking.bytes)} from Hugging Face to this device.`}
            />
            <DialogBody className="grid gap-3">
              <p className="m-0 text-sm">
                Oxidal does not make or ship this model. Its publisher describes
                it as for non-commercial use, and the original Demucs author
                describes it as for research.
              </p>
              <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <a
                  href="https://huggingface.co/HRSadeghi/demucs-onnx#licence"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  Publisher’s terms
                </a>
                <a
                  href="https://github.com/facebookresearch/demucs/issues/327"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  What the Demucs author says
                </a>
              </span>
              <label className="flex min-h-touch items-center gap-2 text-sm">
                <Checkbox
                  checked={accepted}
                  onCheckedChange={(on) => setAccepted(on === true)}
                />
                My use fits these terms
              </label>
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={close}>
                Not now
              </Button>
              <Button
                disabled={!accepted}
                onClick={() => {
                  onInstall(asking.mode);
                  close();
                }}
              >
                Download and install
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </SettingGroup>
  );
}

/** One click for the packs that Oxidal's own sounds use most. */
export function RecommendedPacks({
  names,
  ready,
  readyAfter,
  total,
  installing = false,
  error,
  disabled = false,
  onInstall,
}: {
  /** Recommended packs that are not installed yet. */
  names: string[];
  /** Oxidal sounds whose effects are all here now. */
  ready: number;
  /** The same count once the recommended packs are installed. */
  readyAfter: number;
  total: number;
  installing?: boolean;
  /** Why the last installation stopped. */
  error?: string;
  disabled?: boolean;
  onInstall: () => void;
}) {
  if (!names.length)
    return (
      <SettingNotice className="border-b-0">
        The recommended packs are installed. {ready} of {total} Oxidal sounds
        have every effect they need.
      </SettingNotice>
    );
  return (
    <SettingGroup title="Recommended effects">
      {error && <SettingNotice tone="error">{error}</SettingNotice>}
      <SettingRow
        label={new Intl.ListFormat('en').format(names)}
        caption={`${ready} of ${total} Oxidal sounds have every effect they need now. With ${names.length === 1 ? 'this pack' : 'these packs'}, ${readyAfter} do.`}
      >
        <Button disabled={disabled || installing} onClick={onInstall}>
          <DownloadSimple aria-hidden="true" />
          {installing
            ? 'Installing…'
            : names.length === 1
              ? 'Install'
              : `Install all ${names.length}`}
        </Button>
      </SettingRow>
      {installing && (
        <Caption role="status" className="pt-2">
          Keep this page open until the last pack has finished. Audio stays off
          until then.
        </Caption>
      )}
    </SettingGroup>
  );
}

/** Setup step: optional parts made by other people, installed with a click. */
export function SetupEffects({ children }: { children: ReactNode }) {
  return (
    <>
      <SetupHeading
        title="Add effects and stem splitting"
        text="Both downloads are optional. You can skip this step and come back in Settings → LV2 &amp; stems. Downloads need internet."
      />
      <h2 className="sr-only">Parts to install</h2>
      {children}
    </>
  );
}
