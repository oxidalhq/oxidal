// SPDX-FileCopyrightText: 2027 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  CaretDown,
  ImagesSquare,
  Rectangle,
  SpeakerHifi,
} from '@phosphor-icons/react';

import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  type BlockStyle,
  setBlockStyle,
  useBlockStyle,
} from '../lib/block-style';

const STYLES: {
  id: BlockStyle;
  name: string;
  hint: string;
  Icon: typeof Rectangle;
}[] = [
  {
    id: 'plain',
    name: 'Plain',
    hint: 'Most detail: name, size and settings',
    Icon: Rectangle,
  },
  {
    id: 'pictures',
    name: 'Pictures',
    hint: 'The photo or artwork, with the name on it',
    Icon: ImagesSquare,
  },
  {
    id: 'gear',
    name: 'Gear',
    hint: 'The amp, cab or pedal itself, with live knobs',
    Icon: SpeakerHifi,
  },
];

/** How blocks are drawn, beside Map and Tree. */
export function BlockStyleMenu() {
  const style = useBlockStyle();
  const now = STYLES.find((item) => item.id === style)!;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label={'Block style: ' + now.name}
          title={'Block style: ' + now.name}
          // An upright phone has no room for it. Rig preferences has it too.
          className="w-11 gap-0.5 px-0 max-[429px]:hidden"
        >
          <now.Icon aria-hidden="true" />
          <CaretDown className="size-3" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Block style</DropdownMenuLabel>
        {STYLES.map((item) => (
          <DropdownMenuCheckboxItem
            key={item.id}
            checked={style === item.id}
            onCheckedChange={() => setBlockStyle(item.id)}
          >
            <span className="grid">
              <span className="font-semibold">{item.name}</span>
              <span className="text-xs text-muted-foreground">{item.hint}</span>
            </span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The same choice in Rig preferences, where a phone finds it. */
export function BlockStyleSetting() {
  const style = useBlockStyle();
  const now = STYLES.find((item) => item.id === style)!;
  return (
    <div className="grid gap-2 px-2 py-2 text-sm">
      <span className="grid gap-1">
        Block style
        <span className="text-xs text-muted-foreground">{now.hint}.</span>
      </span>
      <SegmentedControl
        aria-label="Block style"
        value={style}
        onValueChange={(value) => setBlockStyle(value as BlockStyle)}
      >
        {STYLES.map(({ id, name }) => (
          <Segment key={id} value={id}>
            {name}
          </Segment>
        ))}
      </SegmentedControl>
    </div>
  );
}
