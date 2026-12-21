// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '../components/ui/button';
import { CaptureBuilder, type CapturePlan } from './capture-builder';
import { models } from './capture-builder.fixtures';
export function CaptureBuilderDemo() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  return open ? (
    <CaptureBuilder
      models={models.filter((m) =>
        m.name.toLowerCase().includes(search.toLowerCase()),
      )}
      cabinets={[{ id: 'cab1', name: 'Studio cabinet' }]}
      busy={false}
      search={search}
      onSearch={setSearch}
      more={false}
      onMore={() => {}}
      onSave={(plan: CapturePlan) => {
        setName(plan.name);
        setOpen(false);
      }}
      onCancel={() => setOpen(false)}
    />
  ) : (
    <div>
      {name && <p role="status">Saved {name}</p>}
      <Button
        onClick={() => {
          setOpen(true);
          setSearch('');
        }}
      >
        Build a rig from captures
      </Button>
    </div>
  );
}
