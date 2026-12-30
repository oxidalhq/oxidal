// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Faders } from '@phosphor-icons/react';
import { type ReactNode, useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import type { GlyphKey } from '@oxidal/design-system/lib/block-glyphs';
import { pictureFor } from '@oxidal/design-system/lib/effect-picture';
import type { EffectSummary } from '@oxidal/design-system/lib/effect-summary';
import { safeLink } from '@oxidal/design-system/lib/links';
import { oxidalEffectId } from '@oxidal/design-system/lib/oxidal-art';
import type { BlockControl } from '@oxidal/design-system/widgets/block-editor';
import { BlockIdentity } from '@oxidal/design-system/widgets/block-identity';
import { BlockPanelGroups } from '@oxidal/design-system/widgets/block-panel-groups';
import {
  type BlockSource,
  ProviderMark,
} from '@oxidal/design-system/widgets/block-source';
import { EffectArt } from '@oxidal/design-system/widgets/effect-art';
import { EffectKnobs } from '@oxidal/design-system/widgets/effect-knobs';

type Props = {
  label: string;
  /** The kind of effect, which picks its graph. */
  role?: string;
  /** What the plug-in calls itself, such as Reverb. */
  category?: string;
  /** What it runs as. The engine's own block is not an LV2 plug-in. */
  format?: string;
  /** What the effect does, in a line or two. */
  summary?: EffectSummary;
  glyph: GlyphKey;
  controls: BlockControl[];
  /** The saved preset's values, which a knob goes back to. */
  saved: Record<string, number>;
  on: boolean;
  disabled: boolean;
  /** The plugin's own names, units and ranges are still on their way. */
  loading?: boolean;
  source?: BlockSource;
  power: ReactNode;
  /** Which scenes the knobs change. */
  scope?: ReactNode;
  onChange: (id: string, value: number) => void;
  onAll: () => void;
  onRouting: () => void;
};

const graphKey = 'oxidal.focus.effect-graph';

/** Whether effects show their graph, kept on this device. */
function useGraph() {
  const [shown, setShown] = useState(() => {
    try {
      return window.localStorage.getItem(graphKey) !== 'off';
    } catch {
      return true;
    }
  });
  const toggle = () => {
    setShown(!shown);
    try {
      window.localStorage.setItem(graphKey, shown ? 'off' : 'on');
    } catch {
      /* It still changes until the page closes. */
    }
  };
  return [shown, toggle] as const;
}

/** The maker, linking to its page: the same line a capture gives its creator. */
function Maker({ source }: { source: BlockSource }) {
  const [name, page] =
    source.kind === 'oxidal'
      ? ['Oxidal', source.repo]
      : source.kind === 'lv2'
        ? [source.author ?? source.pack.name, source.homepage]
        : [];
  const link = safeLink(page);
  if (!name) return null;
  return (
    <span className="text-sm">
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-wire underline-offset-4 hover:text-brand"
        >
          {name} ↗
        </a>
      ) : (
        name
      )}
    </span>
  );
}

// The panel only changes how the selected plugin is presented. BlockBox
// resolves each port, queues writes and checks the worker's revision.
export function FocusEffect({
  label,
  role,
  category,
  format = 'LV2',
  summary,
  glyph,
  controls,
  saved,
  on,
  disabled,
  loading,
  source,
  power,
  scope,
  onChange,
  onAll,
  onRouting,
}: Props) {
  const [graph, toggleGraph] = useGraph();
  const found = pictureFor(role, label, controls);
  // A gate's graph needs a level reading that the app does not have.
  const hasGraph = !!found && found !== 'gate';
  const art =
    source?.kind === 'oxidal' ? oxidalEffectId(source.crate) : undefined;
  const licence =
    source?.kind === 'oxidal'
      ? source.licence
      : source?.kind === 'lv2'
        ? source.pack.licence
        : undefined;
  return (
    <div className="focus-effect">
      <BlockPanelGroups
        identity={
          <BlockIdentity
            // The maker arrives a moment later; its place is held.
            className="min-h-32"
            picture={
              <EffectArt
                effect={art}
                glyph={glyph}
                square
                className="size-20 shrink-0 rounded-xl @min-[570px]:size-28"
              />
            }
            mark={source && <ProviderMark source={source} />}
            title={label}
            summary={summary}
            details={[category, format, licence]}
          >
            {source && <Maker source={source} />}
          </BlockIdentity>
        }
        power={power}
        scope={scope}
        actions={
          <>
            {hasGraph && (
              <Button
                size="sm"
                variant="outline"
                aria-pressed={graph}
                className="aria-pressed:bg-accent"
                onClick={toggleGraph}
              >
                Graph
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={onAll}>
              <Faders /> All controls
            </Button>
            <Button size="sm" variant="outline" onClick={onRouting}>
              Routing
            </Button>
          </>
        }
      >
        {controls.length || loading ? (
          <EffectKnobs
            name={label}
            role={role}
            controls={controls}
            saved={saved}
            on={on}
            disabled={disabled}
            loading={loading}
            graph={graph}
            onChange={onChange}
          />
        ) : (
          <p className="py-2 text-center text-sm text-muted-foreground">
            No knobs to show here. Open All controls for its settings.
          </p>
        )}
      </BlockPanelGroups>
    </div>
  );
}
