// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { useState } from 'react';

import { Button } from '@oxidal/design-system/components/button';
import { ActionRow } from '@oxidal/design-system/components/form-layout';
import { Caption } from '@oxidal/design-system/components/text';

import { AdjustmentDialog } from '../../AdjustmentDialog';
import type { IdStep } from '../../rigChain';
import { routePath, routeSplitAddPath } from '../../rigRoute';
import { rigBusy } from './mixedRigViewModel';
import { PathLevel } from './PathLevel';
import type { RigViewProps } from './useMixedRigSession';

/** Blocks on a path, nested splits included. */
const blocksOn = (steps: IdStep[]): number =>
  steps.reduce(
    (n, s) =>
      n +
      (typeof s === 'string'
        ? 1
        : s.branches.reduce((m, b) => m + blocksOn(b), 0)),
    0,
  );

/**
 * A split's path levels, with copy, remove and add-path actions.
 * @see docs/interface.md
 */
export function PathLevelsDialog({ rig, vm }: RigViewProps) {
  const { editChain, routingSplit, setPathSides, setRoutingSplit } = rig;
  const { editable, fullRoute, state } = vm;
  const waiting = rigBusy(vm, rig);
  /** Remove path waiting for confirmation: it has effects. */
  const [removing, setRemoving] = useState<{
    split: string;
    path: number;
    effects: number;
  } | null>(null);
  const remove = (split: string, path: number) => {
    setRemoving(null);
    setRoutingSplit(null);
    void editChain((route) => routePath(route, split, path, 'remove'));
  };
  return (
    <>
      {removing && (
        <AdjustmentDialog
          title={`Remove Path ${removing.path + 1}`}
          onCancel={() => setRemoving(null)}
        >
          <p>
            Remove Path {removing.path + 1} and its {removing.effects}{' '}
            {removing.effects === 1 ? 'effect' : 'effects'}?
          </p>
          <ActionRow>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              disabled={waiting}
              onClick={() => remove(removing.split, removing.path)}
            >
              Remove
            </Button>
          </ActionRow>
        </AdjustmentDialog>
      )}
      {routingSplit &&
        (() => {
          const split = (function find(
            steps: typeof fullRoute,
          ): Exclude<NonNullable<typeof fullRoute>[number], string> | null {
            for (const step of steps ?? []) {
              if (typeof step === 'string') continue;
              if (step.split === routingSplit) return step;
              for (const branch of step.branches) {
                const inner = find(branch);
                if (inner) return inner;
              }
            }
            return null;
            // Some presets are drawn from their graph and have no editable route.
          })(fullRoute ?? vm.canvasRoute);
          const live =
            !!split &&
            !!state.control?.controls.some(
              (c) =>
                c.target.kind === 'merge' &&
                c.target.node.startsWith(`${split.merge}-`),
            );
          if (!split || (!editable && !live))
            return (
              <AdjustmentDialog
                title="These paths are fixed"
                onCancel={() => setRoutingSplit(null)}
              >
                <p>
                  This preset sets its own path levels. Turn its blocks on or
                  off, or use its scenes, to change what you hear.
                </p>
              </AdjustmentDialog>
            );
          return (
            <AdjustmentDialog
              title={`Split · ${split.branches.length} paths`}
              description="Each path's level into the merge. Changes are live; Save keeps them."
              onCancel={() => setRoutingSplit(null)}
            >
              <div
                className="grid min-w-0 items-start gap-3 [&>button]:max-w-full [&>button]:justify-self-start"
                aria-label="Path levels"
              >
                {split.branches.map((_, port) => {
                  const sides = ['left', 'right'].map((side) =>
                    state.control?.controls.find(
                      (c) =>
                        c.target.kind === 'merge' &&
                        c.target.node === `${split.merge}-${side}` &&
                        c.target.port === port,
                    ),
                  );
                  return (
                    <div
                      key={`${split.split}:${port}`}
                      className="route-sheet-path"
                    >
                      {sides[0] && sides[1] ? (
                        <PathLevel
                          key={`${split.merge}:${port}`}
                          id={`${split.merge}:${port}`}
                          path={port + 1}
                          left={sides[0]!.value}
                          right={sides[1]!.value}
                          maximum={sides[0]!.maximum}
                          disabled={waiting}
                          onCommit={(left, right) =>
                            setPathSides([
                              [sides[0]!.target, left],
                              [sides[1]!.target, right],
                            ])
                          }
                        />
                      ) : (
                        <span>Path {port + 1}</span>
                      )}
                      {editable && (
                        <ActionRow>
                          <Button
                            variant="outline"
                            aria-label={`Copy path ${port + 1}`}
                            disabled={waiting}
                            onClick={() => {
                              setRoutingSplit(null);
                              void editChain((route) =>
                                routePath(route, split.split, port, 'copy'),
                              );
                            }}
                          >
                            Copy
                          </Button>
                          <Button
                            variant="outline"
                            aria-label={`Remove path ${port + 1}`}
                            disabled={waiting}
                            onClick={() => {
                              const effects = blocksOn(split.branches[port]!);
                              // An empty path goes at once; one with effects asks.
                              if (!effects) remove(split.split, port);
                              else {
                                setRoutingSplit(null);
                                setRemoving({
                                  split: split.split,
                                  path: port,
                                  effects,
                                });
                              }
                            }}
                          >
                            Remove
                          </Button>
                        </ActionRow>
                      )}
                    </div>
                  );
                })}
              </div>
              {editable && (
                <ActionRow>
                  <Button
                    variant="outline"
                    disabled={waiting}
                    onClick={() => {
                      setRoutingSplit(null);
                      void editChain((route) =>
                        routeSplitAddPath(route, split.split),
                      );
                    }}
                  >
                    + Add dry path
                  </Button>
                </ActionRow>
              )}
              {editable && (
                <Caption>
                  Removing the second-last path removes the split. Scene presets
                  keep at least one split.
                </Caption>
              )}
            </AdjustmentDialog>
          );
        })()}
    </>
  );
}
