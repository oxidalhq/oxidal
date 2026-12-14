import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { BlockOutputLevels, IrStereo } from './ir-facts';
import { NativeBandGraph } from './native-band-graph';

const meta: Meta = {
  id: 'widgets-native-block-eq-and-ir',
  title: 'Shared/Widgets/Native block EQ and IR',
};
export default meta;
function Editor() {
  const [bands, setBands] = useState(
    [80, 160, 500, 1500, 3500, 8000].map((freqHz) => ({
      type: 'bell',
      freqHz,
      gainDb: 0,
      q: 1,
    })),
  );
  const [stereo, setStereo] = useState(true);
  return (
    <div className="max-w-xl space-y-3">
      <NativeBandGraph
        enabled
        bands={bands}
        onBand={(index, band) =>
          setBands((list) => list.map((v, i) => (i === index ? band : v)))
        }
      />
      <BlockOutputLevels levels={stereo ? [-12, -18] : [-15, -15]} />
      <IrStereo image={stereo ? 'stereo' : 'mono-user'} onChange={setStereo} />
    </div>
  );
}
export const Cabinet: StoryObj = {
  render: () => <Editor />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const band = canvas.getByRole('button', { name: /^EQ band 2,/ });
    band.focus();
    await userEvent.keyboard('{ArrowUp}');
    await expect(band).toHaveAccessibleName(/0\.5 dB/);
    const stereo = canvas.getByRole('switch', { name: 'Stereo IR' });
    await userEvent.click(stereo);
    await expect(stereo).not.toBeChecked();
    await expect(canvas.getByText('R -15.0 dBFS')).toBeVisible();
  },
};
