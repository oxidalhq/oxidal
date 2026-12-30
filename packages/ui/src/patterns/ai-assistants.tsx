// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import { Plus } from '@phosphor-icons/react';
import * as React from 'react';

import { Button } from '../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '../components/ui/dialog';
import { FormField } from '../components/ui/form-layout';
import { Segment, SegmentedControl } from '../components/ui/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { StableLabel } from '../components/ui/stable-label';
import { Switch } from '../components/ui/switch';
import { Caption, Description } from '../components/ui/text';
import {
  SettingDisclosure,
  SettingGroup,
  SettingNotice,
  SettingRow,
} from './settings-page';

export type AssistantAccess = 'look' | 'create' | 'play';
export type AssistantProgram = 'claude' | 'codex' | 'other';

export type Assistant = {
  id: string;
  name: string;
  program: AssistantProgram;
  access: AssistantAccess;
  /** When it last asked for something, in words; absent when it never has. */
  lastUsed?: string;
};

/** One way to reach this Oxidal from the player's computer. */
export type AssistantAddress = {
  /** What the player sees, such as oxidal.local or 192.168.1.20. */
  label: string;
  /** The full address, such as https://oxidal.local/mcp. */
  url: string;
  hint: string;
  /** Programs refuse an address that the certificate leaves out. */
  covered: boolean;
};

/** Makes the key; the device cannot show it again. */
type CreateAssistant = (
  choice: Omit<Assistant, 'id' | 'lastUsed'>,
) => Promise<{ id: string; key: string }>;

const PROGRAMS: Record<AssistantProgram, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  other: 'Other',
};
/** How a sentence names it. */
const called = (program: AssistantProgram) =>
  program === 'other' ? 'The program' : PROGRAMS[program];

const ACCESS: Record<AssistantAccess, { name: string; meaning: string }> = {
  look: {
    name: 'Look',
    meaning:
      'Reads your rig, library, settings and taste notes. Can request clips made from your recordings. Cannot save changes.',
  },
  create: {
    name: 'Create',
    meaning:
      'Also edits presets in Mine, copies factory sounds, archives AI presets, prepares songs, saves takes and notes, and measures scenes. Can checkpoint a session and restore saved edits. Can run blind comparisons and manage taste notes. Leaves playback alone.',
  },
  play: {
    name: 'Play',
    meaning:
      'Also controls playback, switches sounds, records your guitar and saves live edits. Can edit song timelines and change levels, MIDI, the set list and the start-up preset.',
  },
};

type Guide = {
  /** Where the player uses it, or which program. */
  place: string;
  label: string;
  text: string;
  then: string;
};

/** One thing to paste for each place. An earlier connection goes first. */
function guides(program: AssistantProgram, url: string, key: string): Guide[] {
  const header = `--header "Authorization: Bearer ${key}"`;
  const paste = 'Paste this in a terminal';
  if (program === 'claude') {
    const text = `claude mcp remove --scope user oxidal; claude mcp add --scope user --transport http oxidal ${url} ${header}`;
    return [
      { place: 'Terminal', label: paste, text, then: 'Then start claude.' },
      {
        place: 'Desktop app',
        label: paste,
        text,
        then: 'Then quit and reopen the Claude app, and ask in its Code tab. Ordinary chats cannot reach Oxidal.',
      },
    ];
  }
  if (program === 'codex') {
    const text = `(dir="\${CODEX_HOME:-$HOME/.codex}" && mkdir -p "$dir" && codex mcp remove oxidal && printf '\\n[mcp_servers.oxidal]\\nurl = "%s"\\nhttp_headers = { Authorization = "Bearer %s" }\\n' ${url} ${key} >> "$dir/config.toml")`;
    return [
      { place: 'Terminal', label: paste, text, then: 'Then start codex.' },
      {
        place: 'Desktop app',
        label: paste,
        text,
        then: 'Then quit and reopen the app. Type /mcp in a Codex chat to see Oxidal in the list.',
      },
    ];
  }
  const settings = (extra: object = {}) =>
    JSON.stringify(
      {
        mcpServers: {
          oxidal: {
            type: 'http',
            url,
            headers: { Authorization: `Bearer ${key}` },
            ...extra,
          },
        },
      },
      null,
      2,
    );
  const into = (file: string) => `Add this to ${file}`;
  return [
    {
      place: 'Any program',
      label: 'Add this to its MCP settings',
      text: settings(),
      then: 'It must support MCP over HTTP, also called Streamable HTTP. Some programs ask for the address and the header separately. Ollama runs the model, so connect the program you chat in.',
    },
    {
      place: 'Cursor',
      label: into('~/.cursor/mcp.json'),
      text: settings(),
      then: 'If the file already lists servers, add only the oxidal part. Then restart Cursor.',
    },
    {
      place: 'Gemini CLI',
      label: paste,
      text: `gemini mcp add --scope user --transport http oxidal ${url} ${header}`,
      then: 'Then start gemini. Type /mcp to see Oxidal in the list.',
    },
    {
      place: 'GitHub Copilot',
      label: into('~/.copilot/mcp-config.json'),
      text: settings({ tools: ['*'] }),
      then: 'If the file already lists servers, add only the oxidal part. Then restart VS Code or Copilot.',
    },
    {
      place: 'Kimi Code',
      label: into('~/.kimi-code/mcp.json'),
      text: settings(),
      then: 'If the file already lists servers, add only the oxidal part. Then start a new Kimi session.',
    },
    {
      place: 'OpenCode',
      label: paste,
      text: `opencode mcp add oxidal --global --url ${url} --header "Authorization=Bearer ${key}"`,
      then: 'Then start opencode.',
    },
    {
      place: 'Qwen Code',
      label: paste,
      text: `qwen mcp add --scope user --transport http oxidal ${url} ${header}`,
      then: 'Then start qwen. Type /mcp to see Oxidal in the list.',
    },
  ];
}

/** Where programs look for skills. All but Claude Code share one folder. */
const SHARED_SKILLS = '$HOME/.agents/skills';
const SKILLS: Record<AssistantProgram, string> = {
  claude: '${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills',
  codex: SHARED_SKILLS,
  other: SHARED_SKILLS,
};

/** Fetches the skill from this Oxidal and unpacks it. Pasting it again updates it. */
function skillCommand(program: AssistantProgram, url: string) {
  return `(dir="${SKILLS[program]}" && mkdir -p "$dir" && cd "$dir" && curl -fsS "${url}?skill" -o oxidal-skill.tar && tar -xf oxidal-skill.tar && rm oxidal-skill.tar && echo "Oxidal skill installed")`;
}

type CopyState = 'Copy' | 'Copied' | 'Selected';
const COPY_STATES: CopyState[] = ['Copy', 'Copied', 'Selected'];

function Command({ label, text }: { label: string; text: string }) {
  const [state, setState] = React.useState<CopyState>('Copy');
  const code = React.useRef<HTMLElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('Copied');
    } catch {
      // The browser refused: select the text so it can be copied by hand.
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
      setState('Selected');
    }
  };
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">{label}</span>
        <Button
          size="sm"
          variant="outline"
          aria-label={`${state}: ${label}`}
          onClick={copy}
        >
          <StableLabel value={state} options={COPY_STATES} />
        </Button>
      </div>
      <code
        ref={code}
        className="block rounded-md bg-muted px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap"
      >
        {text}
      </code>
    </div>
  );
}

/** What stops a program from connecting, most likely first. */
function Trouble({
  program: id,
  secure,
}: {
  program: AssistantProgram;
  secure: boolean;
}) {
  const program = called(id);
  const problems = [
    ...(id === 'claude'
      ? [
          {
            see: '“Command not found: claude”',
            fix: 'You have only the desktop app. Install Claude Code for the terminal once, then paste again. The app uses the same connection.',
          },
        ]
      : id === 'codex'
        ? [
            {
              see: '“Command not found: codex”',
              fix: 'Install the Codex command-line app, reopen the terminal and paste again.',
            },
          ]
        : []),
    {
      see: '“Refused” or “unable to connect” on a Mac',
      fix: `Open System Settings, Privacy & Security, Local Network and turn on ${id === 'other' ? 'the program' : program} or your terminal app.`,
    },
    ...(secure
      ? [
          {
            see: 'Something about a certificate',
            fix: 'Install the certificate on that computer, then open a new terminal.',
          },
        ]
      : []),
    {
      see: 'Not found, or it takes too long',
      fix: 'Check that the computer is on the same Wi-Fi as Oxidal, not a guest network, and turn off any VPN. Then try another address above.',
    },
    {
      see: '“Needs a key”, or 401',
      fix: 'The key was removed, or AI assistants are off here. Add the program again.',
    },
    {
      see: 'Connected, but it does not know Oxidal',
      fix: 'Close the program completely and start it again.',
    },
  ];
  return (
    <SettingDisclosure label="It does not connect">
      <dl className="m-0 grid gap-3 text-sm">
        {problems.map(({ see, fix }) => (
          <div key={see} className="grid gap-0.5">
            <dt className="font-medium">{see}</dt>
            <dd className="m-0 text-muted-foreground">{fix}</dd>
          </div>
        ))}
      </dl>
    </SettingDisclosure>
  );
}

/** Two steps in one dialog: choose what it may do, then connect it. */
function AddAssistant({
  addresses,
  assistants,
  onCreate,
  onCertificate,
  onClose,
}: {
  addresses: readonly AssistantAddress[];
  assistants: readonly Assistant[];
  onCreate: CreateAssistant;
  onCertificate: () => void;
  onClose: () => void;
}) {
  const [program, setProgram] = React.useState<AssistantProgram>('claude');
  const [access, setAccess] = React.useState<AssistantAccess>('create');
  const [name, setName] = React.useState('');
  const [made, setMade] = React.useState<{ id: string; key: string }>();
  const [place, setPlace] = React.useState('');
  const [chosen, setChosen] = React.useState(addresses[0]?.url);
  const address = addresses.find(({ url }) => url === chosen) ?? addresses[0];
  const secure = Boolean(address?.url.startsWith('https:'));
  const ways = made && address ? guides(program, address.url, made.key) : [];
  const way = ways.find((each) => each.place === place) ?? ways[0];
  const connected = assistants.some((a) => a.id === made?.id && a.lastUsed);
  const [state, setState] = React.useState<'idle' | 'making' | 'failed'>(
    'idle',
  );
  const create = async () => {
    setState('making');
    try {
      setMade(
        await onCreate({
          program,
          access,
          name:
            name.trim() ||
            (program === 'other' ? 'Other program' : PROGRAMS[program]),
        }),
      );
      setState('idle');
    } catch {
      setState('failed');
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {made && address && way ? (
          <>
            <DialogHeader
              title={
                program === 'other'
                  ? 'Connect your program'
                  : `Connect ${PROGRAMS[program]}`
              }
              description="Do this on the computer where you use it. Oxidal shows this key only once."
            />
            <DialogBody className="auto-rows-max">
              {addresses.length > 1 && (
                <div className="grid gap-1.5">
                  <span className="text-sm font-medium">Address</span>
                  <SegmentedControl
                    aria-label="Address"
                    className="w-full"
                    value={address.url}
                    onValueChange={setChosen}
                  >
                    {addresses.map(({ label, url }) => (
                      <Segment
                        key={url}
                        value={url}
                        className="px-1 text-xs sm:text-sm"
                      >
                        {label}
                      </Segment>
                    ))}
                  </SegmentedControl>
                  <Caption>{address.hint}</Caption>
                  {!address.covered && (
                    <SettingNotice tone="warning">
                      Oxidal's certificate does not include this address, so{' '}
                      {program === 'other' ? 'the program' : PROGRAMS[program]}{' '}
                      will refuse it. Choose another.
                    </SettingNotice>
                  )}
                </div>
              )}
              <div className="grid gap-1.5">
                <span className="text-sm font-medium">
                  {program === 'other' ? 'Program' : 'Where you use it'}
                </span>
                {program === 'other' ? (
                  <Select value={way.place} onValueChange={setPlace}>
                    <SelectTrigger aria-label="Program" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ways.map(({ place }) => (
                        <SelectItem key={place} value={place}>
                          {place}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <SegmentedControl
                    aria-label="Where you use it"
                    className="w-full"
                    value={way.place}
                    onValueChange={setPlace}
                  >
                    {ways.map((each) => (
                      <Segment
                        key={each.place}
                        value={each.place}
                        className="px-1 text-xs sm:text-sm"
                      >
                        {each.place}
                      </Segment>
                    ))}
                  </SegmentedControl>
                )}
              </div>
              <div className="grid gap-1.5">
                <Command
                  key={address.url + way.place}
                  label={way.label}
                  text={way.text}
                />
                <Caption>{way.then}</Caption>
              </div>
              {secure && (
                <SettingRow
                  label="First time on this computer?"
                  caption="Install Oxidal's certificate once, before you connect."
                >
                  <Button size="sm" variant="outline" onClick={onCertificate}>
                    Show me how
                  </Button>
                </SettingRow>
              )}
              <SettingNotice
                live
                className={connected ? 'border-b-0' : undefined}
              >
                {connected ? (
                  <>
                    <strong className="font-medium text-foreground">
                      {called(program)} is connected.
                    </strong>{' '}
                    {access === 'look'
                      ? 'Try asking “What clean presets do I have?”'
                      : 'Try asking “Build me a clean preset with four scenes.”'}
                  </>
                ) : (
                  'Waiting for its first request.'
                )}
              </SettingNotice>
              {!connected && <Trouble program={program} secure={secure} />}
            </DialogBody>
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader title="Add an assistant" />
            <DialogBody>
              <div className="grid gap-1.5">
                <span className="text-sm font-medium">Program</span>
                <SegmentedControl
                  aria-label="Program"
                  className="w-full"
                  value={program}
                  onValueChange={(v) => setProgram(v as AssistantProgram)}
                >
                  {(Object.keys(PROGRAMS) as AssistantProgram[]).map((p) => (
                    <Segment key={p} value={p}>
                      {PROGRAMS[p]}
                    </Segment>
                  ))}
                </SegmentedControl>
              </div>
              <div className="grid gap-1.5">
                <span className="text-sm font-medium">It may</span>
                <SegmentedControl
                  aria-label="It may"
                  className="w-full"
                  value={access}
                  onValueChange={(v) => setAccess(v as AssistantAccess)}
                >
                  {(Object.keys(ACCESS) as AssistantAccess[]).map((a) => (
                    <Segment key={a} value={a}>
                      {ACCESS[a].name}
                    </Segment>
                  ))}
                </SegmentedControl>
                <Caption aria-live="polite" className="min-h-[3.75rem]">
                  {ACCESS[access].meaning}
                </Caption>
                <Caption>
                  At every level, your program may send text and audio clips to
                  its AI provider.
                </Caption>
              </div>
              <FormField>
                Name (optional)
                <input
                  value={name}
                  maxLength={40}
                  placeholder="Studio laptop"
                  onChange={(event) => setName(event.target.value)}
                />
              </FormField>
              {state === 'failed' && (
                <SettingNotice tone="error">
                  Oxidal could not make a key. Try again.
                </SettingNotice>
              )}
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button loading={state === 'making'} onClick={create}>
                Create key
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The skill comes from the device, so it always matches its version. */
function InstallSkill({
  url,
  suggested,
  onCertificate,
}: {
  url: string;
  suggested: AssistantProgram;
  onCertificate: () => void;
}) {
  const [picked, setPicked] = React.useState<AssistantProgram>();
  const program = picked ?? suggested;
  return (
    <SettingGroup title="Oxidal skill">
      <div className="grid gap-3 py-2">
        <Description>
          The skill teaches your program to choose gear, build scenes, prepare
          songs and check a set. Install it on the computer where you use it.
        </Description>
        <SegmentedControl
          aria-label="Install the skill for"
          className="w-full"
          value={program}
          onValueChange={(v) => setPicked(v as AssistantProgram)}
        >
          {(Object.keys(PROGRAMS) as AssistantProgram[]).map((p) => (
            <Segment key={p} value={p}>
              {PROGRAMS[p]}
            </Segment>
          ))}
        </SegmentedControl>
        {url.startsWith('https:') && (
          <SettingRow
            label="First time on this computer?"
            caption="Install Oxidal's certificate once, before you paste. Without it, the command stops."
          >
            <Button size="sm" variant="outline" onClick={onCertificate}>
              Show me how
            </Button>
          </SettingRow>
        )}
        <Command
          key={program}
          label="Paste this in a terminal"
          text={skillCommand(program, url)}
        />
        {program === 'other' && (
          <Caption>
            For Cursor, Gemini CLI, Kimi Code, OpenCode and Qwen Code. They
            share one folder with Codex. A program without skills can read the
            same guide from Oxidal: ask it to read the Oxidal guide first.
          </Caption>
        )}
        <Caption>
          Then start a new chat. After an Oxidal update, paste it again to get
          the new version.
        </Caption>
      </div>
    </SettingGroup>
  );
}

/**
 * Settings › AI assistants: let an AI program on the same network use
 * this device. Off until the owner turns it on; each program has its own key.
 */
export function AiAssistants({
  enabled,
  onEnabledChange,
  assistants,
  addresses,
  onCreate,
  onRemove,
  onCertificate,
}: {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  assistants: readonly Assistant[];
  /** Best one first. */
  addresses: readonly AssistantAddress[];
  onCreate: CreateAssistant;
  onRemove: (assistant: Assistant) => void;
  /** Opens the certificate steps in Settings › Network. */
  onCertificate: () => void;
}) {
  const id = React.useId();
  const [adding, setAdding] = React.useState(false);
  const best = addresses.find(({ covered }) => covered) ?? addresses[0];
  return (
    <>
      <SettingGroup>
        <SettingRow
          id={id}
          label="Allow AI assistants"
          caption={
            enabled
              ? 'Programs with a key can connect from your network.'
              : 'Nothing can connect. Keys you made are kept for later.'
          }
        >
          <Switch id={id} checked={enabled} onCheckedChange={onEnabledChange} />
        </SettingRow>
      </SettingGroup>
      {enabled && (
        <SettingGroup title="Connected programs">
          {assistants.length === 0 && (
            <Description className="py-2">
              Add Claude Code, Codex or any other program that supports MCP,
              then ask for a sound in your own words. New presets appear in
              Mine.
            </Description>
          )}
          {assistants.map((assistant) => (
            <SettingRow
              key={assistant.id}
              label={assistant.name}
              caption={[
                assistant.name !== PROGRAMS[assistant.program] &&
                  PROGRAMS[assistant.program],
                ACCESS[assistant.access].name,
                assistant.lastUsed
                  ? `Used ${assistant.lastUsed}`
                  : 'Not used yet',
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              <Button
                size="sm"
                variant="outline"
                aria-label={`Remove ${assistant.name}`}
                onClick={() => onRemove(assistant)}
              >
                Remove
              </Button>
            </SettingRow>
          ))}
          <div className="pt-3">
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> Add an assistant
            </Button>
          </div>
        </SettingGroup>
      )}
      {enabled && best && (
        <InstallSkill
          url={best.url}
          suggested={assistants[0]?.program ?? 'claude'}
          onCertificate={onCertificate}
        />
      )}
      {adding && (
        <AddAssistant
          addresses={addresses}
          assistants={assistants}
          onCreate={onCreate}
          onCertificate={() => {
            setAdding(false);
            onCertificate();
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}
