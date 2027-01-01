// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { createContext, useContext } from 'react';

import type { SheetDocument, SheetLinks } from '../../api';

export type Reading = { document: SheetDocument; source: string };
type SharedSheet = {
  reading?: Reading;
  links?: SheetLinks;
  source: string;
  sheet?: string;
  loading: boolean;
  error: string;
  missing: boolean;
  entryOwnsMedia: boolean;
  refresh: () => void;
  /** Show this sheet with a cued track, whatever the playing preset links to. */
  choose: (sheet: string, track: string) => void;
  size: number;
  setSize: (size: number) => void;
  chordsVisible: boolean;
  setChordsVisible: (visible: boolean) => void;
  speed: number;
  setSpeed: (speed: number) => void;
  scrollPosition: (id: string) => number;
  rememberScroll: (id: string, top: number) => void;
};
export const LinkedSheetContext = createContext<SharedSheet | null>(null);
export const useSheetChoice = () => useContext(LinkedSheetContext)?.choose;
