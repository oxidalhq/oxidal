// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';

import { ProductFooter } from '../patterns/product-footer';
import { Library } from './library';
import { Perform } from './perform';
import { Rig } from './rig';
import { RigScreen } from './rig-shell';
import { Screen } from './shell';

/**
 * Every product screen rebuilt on the system with fixture data, inside the
 * app shell. Switch the viewport to iPhone 16 and the display mode to see
 * each on stage. The coverage table is in Guide › Screens.
 */
const meta: Meta = {
  id: 'screens-rig-stage-library',
  title: 'Classic/Screens/Rig, Stage, Library',
  parameters: { layout: 'fullscreen' },
};
export default meta;

export const RigPlaying: StoryObj = {
  name: 'Rig · playing',
  render: () => (
    <RigScreen>
      <Rig chainView="map" className="min-h-0 flex-1" />
    </RigScreen>
  ),
};

RigPlaying.play = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  const switcher = within(canvas.getByRole('group', { name: 'Preset' }));
  await expect(
    switcher.getByRole('button', { name: 'Previous preset' }),
  ).toBeDisabled();
  await userEvent.click(
    switcher.getByRole('button', { name: 'Next preset: Echo lead' }),
  );
  await expect(
    canvas.getByRole('heading', { name: 'Echo lead' }),
  ).toBeVisible();
  await expect(
    canvas.queryByRole('button', { name: 'Edit Wet switch' }),
  ).toBeNull();
  const current = within(canvas.getByRole('group', { name: 'Preset' }));
  await expect(
    current.getByRole('button', { name: 'Next preset: Parallel amps' }),
  ).toBeEnabled();
  await userEvent.click(
    current.getByRole('button', { name: 'Previous preset: Rhythm section' }),
  );
  await expect(
    canvas.getByRole('heading', { name: 'Rhythm section' }),
  ).toBeVisible();
  // Search finds a preset by name: in the preset row, or its ⋯ menu on a phone.
  const page = within(canvasElement.ownerDocument.body);
  const search = canvas.queryByRole('button', { name: 'Search' });
  if (search) await userEvent.click(search);
  else {
    await userEvent.click(
      canvas.getByRole('button', { name: 'More preset actions' }),
    );
    await userEvent.click(
      await page.findByRole('menuitem', { name: 'Search' }),
    );
  }
  const dialog = within(
    within(canvasElement.ownerDocument.body).getByRole('dialog', {
      name: 'Choose a preset',
    }),
  );
  await userEvent.type(
    dialog.getByRole('searchbox', { name: 'Find a preset' }),
    'lead',
  );
  await userEvent.click(dialog.getByRole('button', { name: 'Echo lead' }));
  await expect(
    canvas.getByRole('heading', { name: 'Echo lead' }),
  ).toBeVisible();
};

export const CabinetControls: StoryObj = {
  name: 'Rig · stereo cabinet and EQ',
  render: RigPlaying.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: /^Optional cabinet/ }),
    );
    const stereo = await canvas.findByRole('switch', { name: 'Stereo IR' });
    await expect(stereo).toBeChecked();
    await userEvent.click(stereo);
    await expect(stereo).not.toBeChecked();
    const handle = canvas.getByRole('button', { name: /^EQ band 2,/ });
    handle.focus();
    await userEvent.keyboard('{ArrowUp}');
    await expect(handle).toHaveAccessibleName(/0\.5 dB/);
  },
};

export const RigPitch: StoryObj = {
  name: 'Rig · pitch mix',
  render: RigPlaying.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Next preset: Echo lead' }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /^Pitch TONE3000/ }),
    );
    const mix = canvas.getByRole('slider', {
      name: 'Pitch Pitch mix',
    });
    mix.focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(mix).toHaveAttribute('aria-valuenow', '99');
  },
};

export const RigEditHistory: StoryObj = {
  name: 'Rig · Undo and Redo a block adjustment',
  render: RigPlaying.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Next preset: Echo lead' }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /^Pitch TONE3000/ }),
    );
    const mix = canvas.getByRole('slider', { name: 'Pitch Pitch mix' });
    mix.focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(mix).toHaveAttribute('aria-valuenow', '99');
    const bar = within(canvas.getByRole('toolbar', { name: 'Chain tools' }));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(bar.getByRole('button', { name: '1 change' }));
    await userEvent.click(page.getByRole('button', { name: 'Undo edit' }));
    await expect(mix).toHaveAttribute('aria-valuenow', '100');
    await userEvent.click(page.getByRole('button', { name: 'Redo edit' }));
    await expect(mix).toHaveAttribute('aria-valuenow', '99');
  },
};

export const RigAdjustThenAdd: StoryObj = {
  name: 'Rig · keep a block adjustment when adding an effect',
  render: RigPlaying.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Next preset: Echo lead' }),
    );
    const pitch = canvas.getByRole('button', { name: /^Pitch TONE3000/ });
    await userEvent.click(pitch);
    const mix = canvas.getByRole('slider', { name: 'Pitch Pitch mix' });
    mix.focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(mix).toHaveAttribute('aria-valuenow', '99');
    const bloomBlocks = () =>
      canvas.queryAllByRole('button', { name: /^Bloom Reverb/ });
    const originalBlooms = bloomBlocks().length;
    await userEvent.click(
      canvas.getByRole('button', {
        name: 'Add a block after Pitch',
      }),
    );
    const chooser = within(page.getByRole('dialog', { name: 'Add a block' }));
    await userEvent.click(chooser.getByRole('button', { name: /^Effect / }));
    await userEvent.type(
      chooser.getByRole('searchbox', { name: 'Find an effect' }),
      'Bloom',
    );
    await userEvent.click(
      chooser.getByRole('button', { name: 'Add Bloom reverb' }),
    );
    await expect(bloomBlocks()).toHaveLength(originalBlooms + 1);
    if (!canvas.queryByRole('slider', { name: 'Pitch Pitch mix' }))
      await userEvent.click(pitch);
    await expect(
      canvas.getByRole('slider', { name: 'Pitch Pitch mix' }),
    ).toHaveAttribute('aria-valuenow', '99');
  },
};

export const RigDetailedStatus: StoryObj = {
  name: 'Rig · detailed status strip',
  render: () => (
    <RigScreen status="detailed">
      <Rig chainView="map" className="min-h-0 flex-1" />
    </RigScreen>
  ),
};

const REPOSITORY = 'https://github.com/oxidalhq/oxidal';

/**
 * One quiet label over the bottom edge of the Rig: release version, author and
 * licence. The version comes from the web app's package.json and links to its
 * GitHub release, the author links to About and the licence to the LICENSE file
 * on the main branch. It takes no space, has no border and is not on Stage.
 */
export const RigProductFooter: StoryObj = {
  name: 'Rig · product footer',
  render: () => (
    <RigScreen
      footer={
        <ProductFooter
          version="0.1.0"
          releaseHref={`${REPOSITORY}/releases/tag/v0.1.0`}
          author="Richard Sentino"
          aboutHref="#about"
          licence="AGPL-3.0"
          licenceHref={`${REPOSITORY}/blob/main/LICENSE`}
        />
      }
    >
      <Rig chainView="map" className="min-h-0 flex-1" />
    </RigScreen>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: 'v0.1.0' })).toHaveAttribute(
      'href',
      `${REPOSITORY}/releases/tag/v0.1.0`,
    );
    await expect(
      canvas.getByRole('link', { name: 'Richard Sentino' }),
    ).toHaveAttribute('href', '#about');
    await expect(
      canvas.getByRole('link', { name: 'AGPL-3.0' }),
    ).toHaveAttribute('href', `${REPOSITORY}/blob/main/LICENSE`);
  },
};

/** The same line while debugging a deploy: the build id follows the version. */
export const RigProductFooterBuild: StoryObj = {
  name: 'Rig · product footer with build id',
  render: () => (
    <RigScreen
      footer={
        <ProductFooter
          version="0.1.0"
          build="3359a20"
          releaseHref={`${REPOSITORY}/releases/tag/v0.1.0`}
          author="Richard Sentino"
          aboutHref="#about"
          licence="AGPL-3.0"
          licenceHref={`${REPOSITORY}/blob/main/LICENSE`}
        />
      }
    >
      <Rig chainView="map" className="min-h-0 flex-1" />
    </RigScreen>
  ),
};

export const RigImportedGear: StoryObj = {
  name: 'Rig · filter imported presets by gear',
  render: () => (
    <RigScreen>
      <Rig
        chainView="map"
        className="min-h-0 flex-1"
        presetChooserOpen
        importedPresets
      />
    </RigScreen>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const chooser = within(
      page.getByRole('dialog', { name: 'Choose a preset' }),
    );
    await userEvent.click(chooser.getByRole('combobox', { name: 'Gear' }));
    await userEvent.click(await page.findByRole('option', { name: 'Cabinet' }));
    await expect(
      chooser.getByRole('button', { name: 'Marshall 4×12' }),
    ).toBeVisible();
    await expect(
      chooser.queryByRole('button', { name: 'Bogner Fullstack' }),
    ).toBeNull();
  },
};

export const RigPresetChooser: StoryObj = {
  name: 'Rig · preset chooser · long list',
  render: () => (
    <RigScreen>
      <Rig chainView="map" className="min-h-0 flex-1" presetChooserOpen />
    </RigScreen>
  ),
};

RigPresetChooser.play = async ({ canvasElement }) => {
  const page = within(canvasElement.ownerDocument.body);
  const panel = page.getByRole('dialog', { name: 'Choose a preset' });
  const dialog = within(panel);
  const toggle = dialog.getByRole('button', { name: 'MIDI PC numbers' });
  if (toggle.getAttribute('aria-pressed') !== 'true')
    await userEvent.click(toggle);
  await expect(dialog.getByText('PC 0')).toBeVisible();
  await userEvent.click(toggle);
  await expect(
    panel.querySelectorAll('[data-slot="preset-thumb"]'),
  ).toHaveLength(12);
  await expect(
    dialog.getByRole('button', { name: 'Details: Rotor Choir' }),
  ).toBeVisible();
};

export const RigNoAudio: StoryObj = {
  name: 'Rig · audio unavailable',
  render: () => (
    <RigScreen>
      <Rig audio={false} />
    </RigScreen>
  ),
};

export const StagePerform: StoryObj = {
  name: 'Stage · 4-switch controller',
  render: () => (
    <Screen destination="rig">
      <Perform />
    </Screen>
  ),
};

export const StageTenSwitches: StoryObj = {
  name: 'Stage · 10-switch controller',
  render: () => (
    <Screen destination="rig">
      <Perform controller="ten" />
    </Screen>
  ),
};

const libraryStory = (section: string, name: string): StoryObj => ({
  name: `Library · ${name}`,
  render: () => (
    <Screen destination="library">
      <Library section={section} />
    </Screen>
  ),
});

export const LibraryMine = libraryStory('mine', 'Mine');

/** Sort by name, star a preset, then show only favourites (R-6). */
export const LibraryMineFavourites = libraryStory(
  'mine',
  'Mine · sort, favourite and return',
);
LibraryMineFavourites.play = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(canvas.getByRole('button', { name: /Library order/ }));
  await userEvent.click(page.getByRole('menuitemcheckbox', { name: 'Name' }));
  const stars = () => canvas.getAllByRole('button', { name: /^Favourite / });
  const names = stars().map((b) => b.getAttribute('aria-label') ?? '');
  await expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  const plain = stars().find((b) => b.getAttribute('aria-pressed') === 'false');
  if (!plain) throw new Error('Expected a preset that is not a favourite');
  const label = plain.getAttribute('aria-label')!;
  await userEvent.click(plain);
  await userEvent.click(canvas.getByRole('button', { name: /Favourites/ }));
  await expect(canvas.getByRole('button', { name: label })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  for (const star of stars())
    await expect(star).toHaveAttribute('aria-pressed', 'true');
  const search = canvas.getByRole('searchbox', { name: 'Search' });
  await userEvent.type(search, 'remember this search');
  const library = canvas.queryByRole('navigation', {
    name: 'Library sections',
  });
  const choose = async (section: string) => {
    if (library) {
      await userEvent.click(
        within(library).getByRole('button', { name: section }),
      );
    } else {
      await userEvent.click(
        canvas.getByRole('combobox', { name: 'Library section' }),
      );
      await userEvent.click(await page.findByRole('option', { name: section }));
    }
  };
  await choose('Backing tracks');
  await expect(
    canvas.getByRole('heading', { name: 'Backing tracks' }),
  ).toBeVisible();
  await choose('Mine');
  await expect(search).toHaveValue('remember this search');
};
export const LibraryOxidal = libraryStory('oxidal', 'Oxidal sounds');
export const LibraryTone3000 = libraryStory('tone3000', 'TONE3000');
export const LibraryGapless = libraryStory('gapless', 'Gapless Bank');
LibraryGapless.play = async ({ canvasElement }) => {
  const bank = within(canvasElement);
  const handle = bank.getByRole('button', {
    name: /Move Blue Hammer, position 2/,
  });
  handle.focus();
  await userEvent.keyboard('{ArrowUp}');
  await expect(
    bank.getByRole('button', { name: /Move Blue Hammer, position 1/ }),
  ).toBeVisible();
  await userEvent.click(bank.getByRole('button', { name: 'Pin Blue Hammer' }));
  await expect(
    bank.getByRole('button', { name: 'Unpin Blue Hammer' }),
  ).toBeVisible();
  await userEvent.click(
    bank.getByRole('button', { name: 'Switch to Blue Hammer' }),
  );
  await expect(
    bank.getByRole('button', { name: 'Switch to Blue Hammer' }),
  ).toBeDisabled();
  await userEvent.click(bank.getByRole('button', { name: 'Add presets' }));
  const page = within(canvasElement.ownerDocument.body);
  await expect(
    await page.findByRole('checkbox', {
      name: /Brown Crunch · 42f7001a.*Serial chain/,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: /Brown Crunch · 9501f120.*2 scenes/ }),
  ).toBeVisible();
  const source = page.getByRole('combobox', { name: 'Preset source' });
  const chooseSource = async (name: string) => {
    await userEvent.click(source);
    await userEvent.click(await page.findByRole('option', { name }));
  };
  await expect(source).toHaveTextContent('Mine');
  const search = page.getByRole('searchbox', { name: 'Find a preset' });
  await userEvent.type(search, 'Bright');
  await userEvent.click(page.getByRole('checkbox', { name: 'Bright clean' }));
  await chooseSource('Oxidal');
  await expect(search).toHaveValue('');
  await userEvent.click(page.getByRole('checkbox', { name: /Caught Moments/ }));
  await chooseSource('TONE3000');
  await expect(
    page.getByRole('checkbox', { name: /Bogner Fullstack.*missing capture/ }),
  ).toBeDisabled();
  await userEvent.click(
    page.getByRole('checkbox', { name: /Ampeg Bass Drive/ }),
  );
  await expect(page.getByText(/1 new rig will be saved in Mine/)).toBeVisible();
  await chooseSource('Mine');
  await expect(
    page.getByRole('checkbox', { name: /Bright clean/ }),
  ).toBeChecked();
  await userEvent.click(
    page.getByRole('button', { name: 'Create and add 3 to the bank' }),
  );
  for (const [i, name] of [
    'Bright clean',
    'Caught Moments',
    'Ampeg Bass Drive',
  ].entries()) {
    await expect(
      await bank.findByRole('button', {
        name: new RegExp(`Move ${name}, position ${5 + i}`),
      }),
    ).toBeVisible();
  }
  await userEvent.click(
    bank.getByRole('button', { name: 'Plan the next restart' }),
  );
  await userEvent.click(
    bank.getByRole('button', { name: 'Use Pi 5 rehearsal estimate' }),
  );
  await expect(bank.getByText(/No other bank rig fits/)).toBeVisible();
  await userEvent.click(
    bank.getByRole('button', { name: 'Use Pi 5 rehearsal estimate' }),
  );
  const prepare = bank.getByRole('button', {
    name: 'Prepare & restart audio…',
  });
  await userEvent.click(prepare);
  const match = await page.findByRole('checkbox', {
    name: 'Even out levels before restarting',
  });
  await expect(match).toBeChecked();
  await userEvent.click(match);
  await expect(match).not.toBeChecked();
  await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
  await userEvent.click(prepare);
  await expect(
    await page.findByRole('checkbox', {
      name: 'Even out levels before restarting',
    }),
  ).toBeChecked();
  await userEvent.click(
    page.getByRole('button', { name: 'Prepare & restart' }),
  );
  await userEvent.click(bank.getByRole('button', { name: 'Even out bank…' }));
  await expect(await page.findByText(/silent render/)).toBeVisible();
  await userEvent.click(page.getByRole('button', { name: 'Even out bank' }));
  await expect(await bank.findByText(/Bank levels checked/)).toBeVisible();
};
export const LibrarySetList = libraryStory('setlist', 'Set list');
export const LibrarySongbook = libraryStory('songbook', 'Songbook');
export const LibraryTones = libraryStory('tones', 'Tones and IRs');
export const LibraryBacking = libraryStory('backing', 'Backing tracks');
export const LibraryStems = libraryStory('stems', 'Stems');
export const LibraryDi = libraryStory('di', 'DI and reamps');

export const StageSheet: StoryObj = {
  name: "Stage · with the song's chord sheet",
  render: () => (
    <Screen destination="rig">
      <Perform sheet />
    </Screen>
  ),
};

StagePerform.play = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole('button', { name: 'Wet · Off' }));
  await expect(
    canvas.getByRole('button', { name: 'Wet · On' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(canvas.getByRole('button', { name: /^B Crunch/ }));
  await expect(
    canvas.getByRole('button', { name: 'Wet · Off' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(await canvas.findByText(/Scene · Crunch/)).toBeVisible();
  await userEvent.click(canvas.getByRole('button', { name: /^D Next/ }));
  await expect(
    await canvas.findByRole('heading', { level: 1, name: 'Ambient swell' }),
  ).toBeVisible();
  await userEvent.click(canvas.getByRole('button', { name: /Set list:/ }));
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(
    await page.findByRole('button', { name: /^4 · Brown Crunch/ }),
  );
  await expect(
    await canvas.findByRole('heading', { level: 1, name: 'Brown Crunch' }),
  ).toBeVisible();
};

LibraryMine.play = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await userEvent.type(
    canvas.getByRole('searchbox', { name: 'Search' }),
    'lead',
  );
  await expect(
    canvas.getByRole('button', { name: /^Lead boost/ }),
  ).toBeVisible();
  await expect(
    canvas.queryByRole('button', { name: /^Ambient swell/ }),
  ).toBeNull();
};
