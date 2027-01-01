// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ArrowsClockwise,
  ArrowsLeftRight,
  Faders,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Badge, Led } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { CollapsibleSection } from '../components/ui/collapsible';
import { Combobox, type ComboboxOption } from '../components/ui/combobox';
import { NumberField } from '../components/ui/number-field';
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from '../components/ui/popover';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
} from '../components/ui/sheet';
import { Slider } from '../components/ui/slider';
import { StableLabel } from '../components/ui/stable-label';
import { Switch } from '../components/ui/switch';
import { Caption, Label, Title } from '../components/ui/text';
import { Toggle } from '../components/ui/toggle';
import { cn } from '../lib/cn';
import { plainValue } from '../lib/plugin';
import { useVerticalRig } from '../lib/use-media';
import { DockableSheet } from '../patterns/tool-dock';
import type { BlockSource } from './block-source';
import { SourceLine } from './block-source';
import type { ChainBlockModel } from './chain';
import { IrFacts } from './ir-facts';
import { VisualControl } from './visual-control';

export type BlockControl = {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** Confirmed value in the device’s display units. */
  display?: string;
  /** Kept from 0 to 1 and shown from 0 to 100 %. */
  percent?: boolean;
  /** The value that means the control does nothing. */
  offAt?: number;
  /** The first `main` controls show first and in the quick strip. */
  main?: boolean;
  /** Group heading in the full editor (Tone, Time, Mix…). */
  group?: string;
  /** Set by a drawing, not listed as a slider. */
  hidden?: boolean;
  /** On or off, such as Normalize. */
  toggle?: boolean;
};

export type BlockModel = ChainBlockModel & {
  /** Narrower than kind, for the drawing and the layout: delay, reverb, drive, gate. */
  role?: string;
  controls: BlockControl[];
  irImage?: string;
  outputDb?: [number, number];
  bands?: import('./native-band-graph').NativeBand[];
  /** For amps and cabs: the model or impulse response, chosen from a list. */
  source?: { label: string; value: string; options: ComboboxOption[] };
  /** Where the block comes from: its maker, provider and links. */
  origin?: BlockSource;
};

/**
 * The quick editor for one block: its drawing at the top, its main controls
 * as values you drag, the model or IR picker for amps and cabs, bypass, and
 * "All controls" for the sheet. On laptops it is a popover anchored to the
 * block in the chain; on phones it is a bottom sheet. This is where
 * complex blocks (delay, cab, reverb) must stay simple: the drawing shows
 * what the values do, so the words can stay short.
 */
export function BlockQuickEditor({
  block,
  onControl,
  onToggle,
  onSource,
  onAll,
  onSwap,
  visual,
  renderSlider,
  renderValue,
  disabled,
  layout = 'popover',
  className,
}: {
  block: BlockModel;
  onControl: (control: string, value: number) => void;
  onToggle: (on: boolean) => void;
  onSource?: (value: string | null) => void;
  onAll: () => void;
  /** Open the sheet that tries other models or turns the block into another type. */
  onSwap?: () => void;
  /**
   * `sheet` (phones) draws the main values as full-width sliders with
   * readouts, so a thumb sets them without the keyboard taking the screen;
   * `popover` (laptops) draws drag-or-type fields in two columns.
   */
  /** The drawing above the sliders; null for none, such as in a block
   * panel that already draws the block beside its main values. */
  visual?: React.ReactNode;
  renderSlider?: (control: BlockControl) => React.ReactNode;
  renderValue?: (control: BlockControl) => React.ReactNode;
  disabled?: boolean;
  layout?: 'popover' | 'sheet';
  className?: string;
}) {
  const main = block.controls.filter((c) => c.main).slice(0, 4);
  return (
    <div data-slot="block-quick-editor" className={cn('grid gap-3', className)}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2">
        <Led kind={block.kind} on={block.on} />
        {/* Inside the Rig's block sheet the sheet's own header names the block. */}
        <div className="grid min-w-0 [.rig-sheet_&]:hidden">
          <Title
            as={layout === 'sheet' ? 'div' : 'h2'}
            size="sm"
            className="truncate"
          >
            {block.label}
          </Title>
          <Caption as="span" className="small-caps text-xs">
            {block.caption ?? block.kind}
          </Caption>
          {block.origin && <SourceLine source={block.origin} />}
        </div>
        <span className="hidden text-sm font-medium [.rig-sheet_&]:block">
          {block.on ? 'Block on' : 'Bypassed'}
        </span>
        <Toggle
          size="sm"
          pressed={block.on}
          onPressedChange={onToggle}
          disabled={disabled}
        >
          <span className="sr-only">{block.label} </span>
          <StableLabel
            value={block.on ? 'On' : 'Off'}
            options={['On', 'Off']}
          />
        </Toggle>
      </div>
      {visual !== undefined ? (
        visual
      ) : (
        <VisualControl
          kind={block.kind}
          role={block.role}
          controls={block.controls}
          onControl={onControl}
          disabled={disabled}
          className={cn(
            'h-20 rounded-lg border border-border bg-background px-2 py-1 text-foreground',
            !block.on && 'text-muted-foreground',
          )}
        />
      )}
      {block.kind === 'cab' && <IrFacts source={block.origin} />}
      {block.source && onSource && (
        <div className="grid gap-1">
          <Label as="span" className="small-caps text-xs text-muted-foreground">
            {block.source.label}
          </Label>
          <Combobox
            label={block.source.label}
            options={block.source.options}
            value={block.source.value}
            onChange={onSource}
            placeholder={`Search ${block.source.label.toLowerCase()}…`}
          />
        </div>
      )}
      {layout === 'sheet' ? (
        <div
          role="group"
          aria-label="Quick block parameters"
          className="grid gap-4"
        >
          {main.map((control) => (
            <React.Fragment key={control.id}>
              {renderSlider ? (
                renderSlider(control)
              ) : (
                <Slider
                  key={control.id}
                  label={control.label}
                  min={control.min}
                  max={control.max}
                  step={control.step ?? 0.5}
                  value={[control.value]}
                  onValueChange={([value]) =>
                    value !== undefined && onControl(control.id, value)
                  }
                  readout={`${control.value.toFixed(control.step && control.step >= 1 ? 0 : 1)}${control.unit ? ` ${control.unit}` : ''}`}
                  disabled={disabled}
                />
              )}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-3 gap-y-2">
          {main.map((control) => (
            <div key={control.id} className="grid gap-0.5">
              <Label
                as="span"
                className="small-caps text-xs text-muted-foreground"
              >
                {control.label}
              </Label>
              {renderValue ? (
                renderValue(control)
              ) : (
                <NumberField
                  size="sm"
                  className="w-full"
                  label={`${block.label} ${control.label}`}
                  value={control.value}
                  min={control.min}
                  max={control.max}
                  step={control.step ?? 0.5}
                  fine={(control.step ?? 0.5) / 5}
                  unit={control.unit}
                  digits={control.step && control.step >= 1 ? 0 : 1}
                  onChange={(value) => onControl(control.id, value)}
                  disabled={disabled}
                />
              )}
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        {block.unsaved ? <Badge tone="warning">Unsaved</Badge> : <span />}
        <span className="flex flex-wrap justify-end gap-1">
          {onSwap && (
            <Button
              size="sm"
              variant="ghost"
              onClick={onSwap}
              disabled={disabled}
            >
              <ArrowsLeftRight /> Change…
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onAll}>
            <Faders /> All controls
            {block.controls.length > main.length && (
              <span className="text-muted-foreground">
                · {block.controls.length}
              </span>
            )}
          </Button>
        </span>
      </div>
    </div>
  );
}

/** One group of controls; a named group folds away to save scrolling. */
function ControlGroup({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  // Sliders sit in columns when the editor is wide (a laptop's block panel),
  // so none runs across the whole screen.
  const columns =
    'grid gap-x-8 gap-y-3 @3xl/editor:grid-cols-2 @6xl/editor:grid-cols-3';
  if (!title) return <section className={columns}>{children}</section>;
  return (
    <CollapsibleSection title={title} defaultOpen>
      <div className={columns}>{children}</div>
    </CollapsibleSection>
  );
}

/** A full-editor slider previews in the browser and sends one value when the
 * gesture ends. Sending every pointer step made the whole Rig enter and leave
 * its command state repeatedly. */
function CommittedSlider({
  control,
  disabled,
  onControl,
}: {
  control: BlockControl;
  disabled?: boolean;
  onControl: (control: string, value: number) => void;
}) {
  const pointerDown = React.useRef(false);
  const [draft, setDraft] = React.useState<number>();
  const value = draft ?? control.value;
  return (
    <Slider
      disabled={disabled}
      label={control.label}
      aria-valuetext={draft === undefined ? control.display : undefined}
      min={control.min}
      max={control.max}
      step={control.step ?? 0.5}
      value={[value]}
      onPointerDownCapture={() => {
        pointerDown.current = true;
      }}
      onPointerUpCapture={() => {
        pointerDown.current = false;
        setDraft(undefined);
      }}
      onValueChange={([next]) => {
        if (pointerDown.current) setDraft(next);
      }}
      onValueCommit={([next]) => {
        setDraft(undefined);
        if (next !== undefined && next !== control.value)
          onControl(control.id, next);
      }}
      onPointerCancel={() => {
        pointerDown.current = false;
        setDraft(undefined);
      }}
      readout={
        draft === undefined && control.display
          ? control.display
          : (plainValue(control, value) ??
            `${value.toFixed(control.step && control.step >= 1 ? 0 : 1)}${control.unit ? ` ${control.unit}` : ''}`)
      }
    />
  );
}

/** Every control of the block, grouped, as sliders with readouts. */
export function BlockFullEditor({
  block,
  onControl,
  onReset,
  visual,
  renderSlider,
  disabled,
  details,
}: {
  block: BlockModel;
  onControl: (control: string, value: number) => void;
  onReset?: () => void;
  /** The drawing above the sliders; null for none, such as in a block
   * panel that already draws the block beside its main values. */
  visual?: React.ReactNode;
  renderSlider?: (control: BlockControl) => React.ReactNode;
  disabled?: boolean;
  details?: React.ReactNode;
}) {
  const groups = new Map<string, BlockControl[]>();
  for (const control of block.controls.filter((c) => !c.hidden)) {
    const key = control.group ?? '';
    groups.set(key, [...(groups.get(key) ?? []), control]);
  }
  return (
    <div data-slot="block-full-editor" className="@container/editor grid gap-5">
      {block.kind === 'cab' && <IrFacts source={block.origin} hint />}
      {visual !== undefined ? (
        visual
      ) : (
        <VisualControl
          kind={block.kind}
          role={block.role}
          controls={block.controls}
          onControl={onControl}
          disabled={disabled}
          className="h-28 rounded-lg border border-border bg-background px-2 py-1"
        />
      )}
      <div role="group" aria-label="Block parameters" className="grid gap-5">
        {[...groups.entries()].map(([group, controls]) => (
          <ControlGroup key={group} title={group}>
            {controls.map((control) =>
              control.toggle ? (
                <label
                  key={control.id}
                  className="flex min-h-touch items-center justify-between gap-3 text-sm font-medium"
                >
                  {control.label}
                  <Switch
                    aria-label={control.label}
                    checked={control.value >= 0.5}
                    disabled={disabled}
                    onCheckedChange={(on) =>
                      onControl(control.id, on ? control.max : control.min)
                    }
                  />
                </label>
              ) : renderSlider ? (
                <React.Fragment key={control.id}>
                  {renderSlider(control)}
                </React.Fragment>
              ) : (
                <CommittedSlider
                  key={control.id}
                  control={control}
                  disabled={disabled}
                  onControl={onControl}
                />
              ),
            )}
          </ControlGroup>
        ))}
      </div>
      {details}
      {onReset && (
        <Button variant="outline" size="sm" className="w-fit" onClick={onReset}>
          <ArrowsClockwise /> Reset to saved
        </Button>
      )}
    </div>
  );
}

/**
 * Anchors the quick editor to the block on `md+` (popover) and opens it as
 * a bottom sheet below; the full editor is always a sheet. `anchor` is the
 * block's element in the chain.
 */
export function BlockEditor({
  block,
  open,
  onOpenChange,
  anchor,
  onControl,
  onToggle,
  onSource,
  onReset,
  onSwap,
  visual,
  fullVisual,
  renderSlider,
  disabled,
  details,
  fullOpen,
  onFullOpenChange,
}: {
  block: BlockModel | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: HTMLElement | null;
  onControl: (block: string, control: string, value: number) => void;
  onToggle: (block: string, on: boolean) => void;
  onSource?: (block: string, value: string | null) => void;
  onReset?: (block: string) => void;
  onSwap?: (block: string) => void;
  visual?: React.ReactNode;
  fullVisual?: React.ReactNode;
  renderSlider?: (control: BlockControl) => React.ReactNode;
  disabled?: boolean;
  details?: React.ReactNode;
  fullOpen?: boolean;
  onFullOpenChange?: (open: boolean) => void;
}) {
  const [ownFull, setOwnFull] = React.useState(false);
  const full = fullOpen ?? ownFull;
  const setFull = onFullOpenChange ?? setOwnFull;
  const phone = useVerticalRig();
  if (!block) return null;
  const quick = (
    <BlockQuickEditor
      block={block}
      visual={visual}
      renderSlider={renderSlider}
      disabled={disabled}
      onControl={(control, value) => onControl(block.id, control, value)}
      onToggle={(on) => onToggle(block.id, on)}
      onSource={onSource ? (value) => onSource(block.id, value) : undefined}
      onAll={() => {
        onOpenChange(false);
        setFull(true);
      }}
      onSwap={
        onSwap
          ? () => {
              onOpenChange(false);
              onSwap(block.id);
            }
          : undefined
      }
      layout={phone ? 'sheet' : 'popover'}
    />
  );
  return (
    <>
      {phone ? (
        <Sheet open={open} onOpenChange={onOpenChange}>
          <SheetContent
            side="bottom"
            onOpenChange={onOpenChange}
            aria-describedby={undefined}
          >
            <SheetHeader
              title={block.label}
              description={block.caption ?? block.kind}
              className="sr-only"
            />
            <SheetBody>{quick}</SheetBody>
          </SheetContent>
        </Sheet>
      ) : (
        <Popover open={open} onOpenChange={onOpenChange}>
          <PopoverAnchor
            virtualRef={anchor ? { current: anchor } : undefined}
          />
          <PopoverContent
            side="bottom"
            align="start"
            className="w-80"
            onOpenAutoFocus={(event) => event.preventDefault()}
          >
            {quick}
          </PopoverContent>
        </Popover>
      )}
      <DockableSheet
        id="block-controls"
        title={block.label}
        description={block.caption ?? block.kind}
        open={full}
        onOpenChange={setFull}
        footer={
          <Button variant="outline" onClick={() => setFull(false)}>
            Done
          </Button>
        }
      >
        {(!block.on || block.unsaved) && (
          <div className="flex gap-1">
            {!block.on && <Badge tone="warning">Off</Badge>}
            {block.unsaved && <Badge tone="warning">Unsaved</Badge>}
          </div>
        )}
        <BlockFullEditor
          block={block}
          visual={fullVisual}
          renderSlider={renderSlider}
          disabled={disabled}
          details={details}
          onControl={(control, value) => onControl(block.id, control, value)}
          onReset={onReset ? () => onReset(block.id) : undefined}
        />
      </DockableSheet>
    </>
  );
}
