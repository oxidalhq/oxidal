// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@oxidal/design-system/components/select';
import { Caption } from '@oxidal/design-system/components/text';

/** Shared labelled selector for rig tools. @see docs/interface.md */
export function ControlChoice({
  label,
  value,
  items,
  change,
  disabled,
}: {
  label: string;
  value: string;
  items: [string, string][];
  change: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid min-w-0 gap-1">
      <Caption>{label}</Caption>
      <Select disabled={disabled} value={value} onValueChange={change}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map(([id, name]) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
