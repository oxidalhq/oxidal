// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  ChartLine,
  DotsThree,
  Gear,
  Guitar,
  MagnifyingGlass,
} from '@phosphor-icons/react';
import { type ReactNode, type Ref, useId } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { cn } from '../lib/cn';
import { useNowPlayingSlot } from '../lib/now-playing-slots';
import { useMedia } from '../lib/use-media';
import type { CapsuleShell, Destination } from './app-shell';
import { MenuGroups } from './menu-groups';
import { MuteToggle } from './rig-top-bar';

type Props = Pick<
  CapsuleShell,
  | 'muted'
  | 'onMute'
  | 'muteDisabled'
  | 'menu'
  | 'presetName'
  | 'wordmark'
  | 'credit'
> & {
  identity: Ref<HTMLSpanElement>;
  actions: Ref<HTMLSpanElement>;
  extras: Ref<HTMLSpanElement>;
  health: ReactNode;
  onNavigate: (destination: Destination) => void;
  onSearch: () => void;
};

// Keep the picker and performance actions anchored to opposite edges. The
// space between them belongs to the signal path, even when the menu is open.
export function FocusNavigation({
  identity,
  actions,
  extras,
  health,
  onNavigate,
  onSearch,
  muted,
  onMute,
  muteDisabled,
  menu,
  presetName,
  wordmark,
  credit,
}: Props) {
  const compact = useMedia('(max-width: 47.99rem)');
  const tray = useId();
  const slot = useNowPlayingSlot('menu');
  const presetSlot = useNowPlayingSlot('preset');
  const more = (
    <Button
      size="icon"
      variant="ghost"
      className="size-touch"
      aria-label="Preset actions"
      title="Preset actions and device health"
      popoverTarget={tray}
    >
      <DotsThree />
    </Button>
  );
  return (
    <header
      data-slot="focus-navigation"
      className="pointer-events-none sticky top-0 z-strip flex h-16 min-w-0 items-center justify-between gap-1 px-2 pt-[var(--safe-top)] md:px-page lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
    >
      {/* A short fade from the page colour keeps the preset name readable
          when a zoomed map passes under the header, as on the Open header. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[calc(var(--safe-top,0px)+4.5rem)] bg-linear-to-b from-background via-background/80 to-transparent max-md:via-background [[data-display=epaper]_&]:hidden"
      />
      <div className="flex min-w-0 items-center gap-0.5 lg:contents md:pointer-fine:relative md:pointer-fine:translate-y-6 md:pointer-fine:pt-8">
        <div className="contents lg:flex lg:min-w-0 lg:items-center lg:gap-2 lg:justify-self-start">
          <Button
            size="sm"
            className="pointer-events-auto h-11 shrink-0 px-1 max-sm:min-w-11 lg:justify-self-start md:pointer-fine:absolute md:pointer-fine:top-0 md:pointer-fine:left-0 md:pointer-fine:h-6 md:pointer-fine:gap-2 lg:pointer-fine:static lg:pointer-fine:h-11"
            variant="ghost"
            title="Oxidal · Library"
            aria-label="Library"
            onClick={() => onNavigate('library')}
          >
            <picture>
              {/* A phone keeps only the ø, so the preset name has room. */}
              <source media="(max-width: 39.99rem)" srcSet="/brand/mark.svg" />
              <img
                src={wordmark || '/brand/wordmark.svg'}
                alt="Oxidal"
                className={cn(
                  'h-auto w-[90px] max-sm:size-5 md:w-[108px]',
                  'max-sm:[[data-display=stage]_&]:invert',
                  !wordmark && '[[data-display=stage]_&]:invert',
                )}
              />
            </picture>
          </Button>
          {/* A phone, upright or on its side, keeps this line at the bottom. */}
          <div className="mr-2 hidden min-w-0 shrink-[999] md:pointer-fine:absolute md:pointer-fine:top-0 md:pointer-fine:left-[8.25rem] lg:pointer-fine:static [&_a]:pointer-events-auto [@media(min-width:680px)_and_(min-height:561px)]:flex">
            {credit}
          </div>
        </div>
        <div
          data-slot="focus-preset-nav"
          className="focus-nav-group pointer-events-auto flex min-w-0 items-center gap-0.5 lg:max-w-[48vw] lg:justify-self-center"
        >
          {presetSlot ? (
            createPortal(
              <span
                ref={identity}
                className="flex w-full min-w-0 items-center justify-center [&_[aria-haspopup]]:min-h-11 [&_[aria-haspopup]]:max-w-full [&_[aria-haspopup]]:font-sans [&_[aria-haspopup]]:text-xl [&_[aria-haspopup]]:font-semibold [&_[aria-haspopup]]:tracking-tight [&_[data-no-neighbour]]:invisible [&_[data-preset-prefix]]:sr-only [&_[data-preset-step]]:size-touch"
              />,
              presetSlot,
            )
          ) : (
            <>
              <span
                ref={identity}
                className={cn(
                  'peer flex min-w-0 items-center [&_[aria-haspopup]]:font-sans [&_[data-preset-prefix]]:sr-only',
                  'md:[&_[aria-haspopup]]:max-w-[min(48vw,42rem)] md:[&_[aria-haspopup]]:text-2xl md:[&_[aria-haspopup]]:tracking-tight md:[&_[data-no-neighbour]]:hidden',
                  'lg:[&_[aria-haspopup]]:max-w-[min(36vw,35rem)]',
                  'max-md:[&_[aria-haspopup]]:min-h-11 max-md:[&_[data-no-neighbour]]:hidden max-[480px]:[&_[data-preset-step]]:hidden',
                  'max-[380px]:[&_[aria-haspopup]]:gap-0.5 max-[380px]:[&_[aria-haspopup]]:px-0 max-[380px]:[&_[aria-haspopup]_svg]:size-3',
                  'max-[480px]:[&_.truncate]:line-clamp-2 max-[480px]:[&_.truncate]:text-sm max-[480px]:[&_.truncate]:leading-tight max-[480px]:[&_.truncate]:wrap-anywhere max-[480px]:[&_.truncate]:text-clip max-[480px]:[&_.truncate]:whitespace-normal',
                )}
              />
              <strong className="hidden truncate text-lg peer-empty:inline">
                {presetName}
              </strong>
            </>
          )}
          {compact && (slot ? createPortal(more, slot) : more)}
          <div
            id={tray}
            popover={compact ? 'auto' : undefined}
            className={cn(
              'm-0 items-center gap-1 text-foreground open:flex max-md:fixed max-md:inset-auto max-md:max-w-[calc(100vw-1rem)] max-md:flex-wrap max-md:rounded-xl max-md:border max-md:border-border max-md:bg-card max-md:p-1 max-md:shadow-raised md:flex',
              slot
                ? 'max-md:top-48 max-md:right-2'
                : 'max-md:top-16 max-md:left-2',
            )}
          >
            <span ref={extras} className="flex shrink-0 items-center" />
            {compact && health}
          </div>
        </div>
      </div>
      <div className="focus-nav-group pointer-events-auto flex shrink-0 items-center gap-0.5 md:gap-1 lg:justify-self-end md:pointer-fine:px-1 max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11">
        <span ref={actions} className="flex items-center" />
        {!compact && (
          <div className="[&_[data-slot=health-status]]:h-touch [&_[data-slot=health-status]]:min-w-touch [&_[data-slot=health-status]]:justify-center max-xl:[&_[data-slot=health-word]]:sr-only [&_[data-tone=good]_[data-slot=health-word]]:sr-only">
            {health}
          </div>
        )}
        <MuteToggle
          size="sm"
          compact
          muted={muted}
          onMute={onMute}
          className="size-touch justify-center p-0 data-[state=off]:border-transparent"
          disabled={muteDisabled}
        />
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon"
              variant="ghost"
              title="Settings and tools"
              aria-label="Menu"
            >
              <Gear />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-h-[min(90dvh,var(--radix-dropdown-menu-content-available-height))] w-60 overflow-y-auto overscroll-contain rounded-xl [&_[role^=menuitem]]:min-h-11 [@media(pointer:fine)]:[&_[role^=menuitem]]:min-h-9"
          >
            <DropdownMenuItem onSelect={onSearch}>
              <MagnifyingGlass />
              Search
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onNavigate('settings')}>
              <Gear />
              Settings
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onNavigate('guitars')}>
              <Guitar />
              Guitars
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onNavigate('levels')}>
              <ChartLine />
              Levels
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <MenuGroups groups={menu} trailingCheck />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
