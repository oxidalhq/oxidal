// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentProps } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import type { Assistant } from './ai-assistants';
import { AiAssistantsDemo } from './ai-assistants.demo';
import { SettingsPage } from './settings-page';
import { SETTINGS_SECTIONS } from './settings-sections';

const CONNECTED: Assistant[] = [
  {
    id: 'studio',
    name: 'Studio laptop',
    program: 'claude',
    access: 'create',
    lastUsed: '5 minutes ago',
  },
  { id: 'codex', name: 'Codex', program: 'codex', access: 'look' },
];

function Demo(props: ComponentProps<typeof AiAssistantsDemo>) {
  return (
    <SettingsPage
      sections={SETTINGS_SECTIONS}
      current="assistants"
      onSelect={() => {}}
    >
      <AiAssistantsDemo {...props} />
    </SettingsPage>
  );
}

const meta: Meta = {
  title: 'Classic/Device/AI assistants',
  parameters: { layout: 'padded' },
};
export default meta;

export const Off: StoryObj = { render: () => <Demo /> };

export const Connected: StoryObj = {
  render: () => <Demo on start={CONNECTED} />,
};

export const LookOnly: StoryObj = {
  name: 'Look suggests a request the program can carry out',
  render: () => <Demo on connects />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Add an assistant' }),
    );
    await expect(page.getByText(/Also edits presets in Mine/)).toBeVisible();
    await expect(
      page.getByText(/audio clips to its AI provider/),
    ).toBeVisible();
    await userEvent.click(page.getByRole('radio', { name: 'Play' }));
    await expect(page.getByText(/records your guitar/)).toBeVisible();
    await userEvent.click(page.getByRole('radio', { name: 'Look' }));
    await expect(page.getByText(/Cannot save changes/)).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Create key' }));
    await expect(
      await page.findByText(
        /What clean presets do I have/,
        {},
        { timeout: 5000 },
      ),
    ).toBeVisible();
    await expect(page.queryByText(/Build me a clean preset/)).toBeNull();
  },
};

export const Connects: StoryObj = {
  name: 'The page says when the program is connected',
  render: () => <Demo on connects />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Add an assistant' }),
    );
    await userEvent.click(page.getByRole('button', { name: 'Create key' }));
    await expect(await page.findByText(/^Waiting/)).toBeVisible();
    await userEvent.click(page.getByRole('radio', { name: '192.168.1.20' }));
    await expect(page.getByText(/will refuse it/)).toBeVisible();
    await userEvent.click(page.getByRole('radio', { name: '10.42.0.1' }));
    await expect(page.getByText(/https:\/\/10\.42\.0\.1\/mcp/)).toBeVisible();
    await expect(
      await page.findByText('Claude Code is connected.', {}, { timeout: 5000 }),
    ).toBeVisible();
  },
};

export const CodexSetup: StoryObj = {
  name: 'Codex uses the configured home folder',
  render: () => <Demo on />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Add an assistant' }),
    );
    await userEvent.click(page.getByRole('radio', { name: 'Codex' }));
    await userEvent.click(page.getByRole('button', { name: 'Create key' }));
    const command = await page.findByText(/codex mcp remove oxidal/);
    await expect(command).toHaveTextContent('${CODEX_HOME:-$HOME/.codex}');
    await expect(command).toHaveTextContent('>> "$dir/config.toml"');
    await userEvent.click(page.getByRole('radio', { name: 'Desktop app' }));
    await expect(page.getByText(/codex mcp remove oxidal/)).toHaveTextContent(
      '>> "$dir/config.toml"',
    );
  },
};

export const Skill: StoryObj = {
  name: 'Install the skill from this Oxidal',
  render: () => <Demo on start={CONNECTED} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Without the device's certificate the command stops, so that step is first.
    await expect(
      canvas.getByText('First time on this computer?'),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Show me how' }),
    ).toBeVisible();
    const command = canvas.getByText(/curl -fsS/);
    await expect(command).toHaveTextContent('"https://oxidal.local/mcp?skill"');
    await expect(command).toHaveTextContent('$HOME/.claude}/skills');
    await userEvent.click(canvas.getByRole('radio', { name: 'Codex' }));
    await expect(canvas.getByText(/curl -fsS/)).toHaveTextContent(
      '$HOME/.agents/skills',
    );
    await userEvent.click(canvas.getByRole('radio', { name: 'Other' }));
    await expect(canvas.getByText(/curl -fsS/)).toHaveTextContent(
      '$HOME/.agents/skills',
    );
    await expect(canvas.getByText(/A program without skills/)).toBeVisible();
    // The command can be shown again, so it never holds a key.
    await expect(canvas.queryByText(/Bearer/)).toBeNull();
  },
};

export const OtherProgram: StoryObj = {
  name: 'Connect Cursor, Gemini CLI or any other program',
  render: () => <Demo on />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Add an assistant' }),
    );
    await userEvent.click(page.getByRole('radio', { name: 'Other' }));
    await userEvent.click(page.getByRole('button', { name: 'Create key' }));
    await expect(await page.findByText(/"mcpServers"/)).toBeVisible();
    for (const [name, text] of [
      ['Cursor', /"mcpServers"/],
      ['Gemini CLI', /^gemini mcp add --scope user --transport http oxidal/],
      ['GitHub Copilot', /"tools"/],
      ['Kimi Code', /"mcpServers"/],
      ['OpenCode', /^opencode mcp add oxidal --global/],
      ['Qwen Code', /^qwen mcp add/],
    ] as const) {
      await userEvent.click(page.getByRole('combobox', { name: 'Program' }));
      await userEvent.click(await page.findByRole('option', { name }));
      const command = await page.findByText(text);
      await expect(command).toBeVisible();
      await expect(command).toHaveTextContent('https://oxidal.local/mcp');
      await expect(command).toHaveTextContent(/Authorization.*Bearer/);
    }
  },
};

export const AddAndRemove: StoryObj = {
  name: 'Turn on, add Codex, then remove it',
  render: () => <Demo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await expect(
      canvas.queryByRole('button', { name: 'Add an assistant' }),
    ).toBeNull();
    await userEvent.click(
      canvas.getByRole('switch', { name: 'Allow AI assistants' }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add an assistant' }),
    );
    let dialog = within(await page.findByRole('dialog'));
    await userEvent.click(dialog.getByRole('radio', { name: 'Codex' }));
    await userEvent.click(dialog.getByRole('radio', { name: 'Look' }));
    await expect(
      dialog.getByText(
        /Can request clips made from your recordings\. Cannot save changes\./,
      ),
    ).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Create key' }));
    dialog = within(await page.findByRole('dialog', { name: 'Connect Codex' }));
    await expect(dialog.getByText(/mcp_servers.oxidal/)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }));
    await expect(canvas.getByText('Look · Not used yet')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Remove Codex' }));
    await userEvent.click(
      within(
        await page.findByRole('dialog', { name: 'Remove Codex?' }),
      ).getByRole('button', { name: 'Remove' }),
    );
    await expect(canvas.queryByText('Look · Not used yet')).toBeNull();
  },
};
