# Browser terminal and diagnostics

Oxidal runs without a screen or keyboard, so maintenance happens in the
browser. **Settings → Maintenance** offers three tools.

| Tool                   | Runs as        | Use it to                                                 |
| ---------------------- | -------------- | --------------------------------------------------------- |
| Restricted diagnostics | `oxidal-debug` | Run one short command and read its output.                |
| Interactive terminal   | `oxidal-debug` | Work in a shell that stays open: logs, files, live tools. |
| Administrator terminal | `oxidal-admin` | Change the system with `sudo`.                            |

All three use the same signed-in HTTPS connection and origin checks as the rest
of the interface.

```mermaid
flowchart LR
    Browser -->|HTTPS, signed in| Proxy[nginx]
    Proxy --> Daemon[oxidald]
    Daemon -->|Unix socket, identity checked| Debug[oxidal-debug.service]
    Daemon -->|Unix socket, identity checked| Term[oxidal-terminal.service]
    Daemon -->|Unix socket, identity checked| Admin[oxidal-admin-terminal.service]
    Debug --> S1[One command, no privileges]
    Term --> S2[Shell, no privileges]
    Admin --> S3[Shell with sudo]
```

The daemon never starts a shell itself and never runs command text. Each
service checks who is connecting on its Unix socket and refuses anyone else.

## Restricted diagnostics

Turn on debug mode in Settings. It stays on for 15 minutes.

| Limit            | Value                                                        |
| ---------------- | ------------------------------------------------------------ |
| Commands at once | One                                                          |
| Command length   | 2 KiB                                                        |
| Output kept      | 8 KiB of standard output and error combined                  |
| Run time         | 30 seconds                                                   |
| Processes        | 32                                                           |
| Memory and CPU   | 128 MiB and 20% of one processor                             |
| Privileges       | None. It cannot change network settings or install packages. |

- Each command starts a fresh `/bin/sh` with a clean environment and no saved
  history.
- Closing the browser leaves an accepted command running until it finishes or
  reaches the time limit. Reopen the page to read the result.
- Turning debug mode off cancels a running command.
- The result is kept in memory only. It is lost when the daemon restarts.
- Do not put passwords in commands. The output is shown to anyone signed in.

## Interactive terminal

Choose **Start terminal** to open a Bash shell as `oxidal-debug`.

- The shell keeps running when you close the panel or the browser. Reopening
  attaches to the same session without running anything again.
- **End session** stops the shell and every process it started.
- There is no time limit and no output limit.
- It has no privileges. `sudo`, package installation and system changes are
  not available.
- It starts in `/run/oxidal-terminal` with no startup scripts and no saved
  history. Temporary files there are removed when the session ends.
- The device keeps the last 256 KiB of output for reconnecting, and the browser
  keeps 2,000 lines. If the browser falls behind, the view marks the gap.
- Several signed-in viewers share one shell. If two type at once, one may be
  told to retry so that input is never duplicated.
- The interface does not store what you type or what the shell prints.

## Administrator terminal

Choose **Administrator**, then **Start terminal**, to open a shell as
`oxidal-admin` in `/home/oxidal-admin`.

- `sudo` asks for the device's recovery administrator password. Oxidal does not
  store that password and cannot skip it.
- Unlike the other two tools, this one can change the system.
- Switching between the two terminals leaves the other running. End each
  session when you finish.

> [!WARNING]
> Anyone who can sign in to the interface and knows the administrator password
> can change the system from the browser. Keep both passwords private.

## Tests

- Rust tests run a real terminal: input, environment, resizing, reconnecting,
  Ctrl-C, long output and a command longer than 30 seconds.
- API tests cover the disabled state, strict request parsing and requests from
  another origin.
- Browser tests cover enabling, running, reconnecting and cancelling.
- The image boot test checks the real service accounts and that a process
  which escapes the shell is still cleaned up.

Using the terminal on a physical device while audio plays has not been tested.
