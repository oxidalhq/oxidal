// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '../components/ui/dropdown-menu';
import type { CapsuleMenuItem } from './floating-capsule';
export function MenuGroups({
  groups: menu,
  trailingCheck,
}: {
  groups: CapsuleMenuItem[][];
  trailingCheck?: boolean;
}) {
  return (
    <>
      {menu.map((group, g) => (
        <DropdownMenuGroup key={g}>
          {g > 0 && <DropdownMenuSeparator />}
          {group.map((item) =>
            item.checked === undefined ? (
              <DropdownMenuItem
                key={item.id}
                destructive={item.destructive}
                disabled={item.disabled}
                onSelect={item.onSelect}
              >
                {item.icon} {item.label}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuCheckboxItem
                key={item.id}
                className={
                  trailingCheck
                    ? 'pr-9 pl-3 [&>span]:right-3 [&>span]:left-auto'
                    : undefined
                }
                checked={item.checked}
                disabled={item.disabled}
                onSelect={item.onSelect}
              >
                {item.icon} {item.label}
              </DropdownMenuCheckboxItem>
            ),
          )}
        </DropdownMenuGroup>
      ))}
    </>
  );
}
