# sessions-ls

List every terminal coding agent (opencode, claude, pi) running in a tmux pane,
with its session name and status, and jump straight to the pane.

Installed by `install.sh` as `~/bin/sessions-ls`, plus the short alias
`~/bin/sl`, `~/bin/sl-fast`, `~/bin/tlock` and `~/bin/tlock-monitor` (and
`~/.local/bin/tlock`). The files in `bin/` are OS-agnostic routers: at runtime
they use, in order:

1. `$SESSIONS_LS_DIR`
2. the release installed in `~/.local/share/sessions-ls` (the right binary for
   this OS/arch)
3. the development checkout in `~/self/sessions-ls` (`build/` first)

`sl-fast` falls back to the Python implementation when no native binary is
available, and `install.sh` builds the checkout or installs the release
depending on what it finds.

`tlock` and `tlock-monitor` live in their own repo/release. The routers prefer
`~/.local/share/tlock`, then older `~/.local/share/sessions-ls` installs, then
`~/self/tlock` and `~/self/sessions-ls`. `pase` is a Python CLI installed with
`pipx` from `4lb0/pase`.

## Usage

```
sessions-ls              # interactive picker, refreshes itself every second
sessions-ls | less       # pipeline: plain listing, newest activity first
sessions-ls --plain      # same as above, explicitly
sessions-ls --header     # plain listing with a header row
sessions-ls --json       # machine readable
sessions-ls count        # tmux status-bar counters (same as --count)
sl                       # short alias for sessions-ls
```

Interactive keys:

| key            | action                          |
| -------------- | ------------------------------- |
| `↑` `↓` / `j` `k` | move selection               |
| `Enter`        | jump to that pane in tmux       |
| `g` / `G`      | first / last                    |
| `r`            | re-sort by activity             |
| `Ctrl+A`       | open `pase tui`, return on quit |
| `q` / `Esc`    | quit                            |

Plain output is shaped like `ls -lht`: long-ish, human ages (`now`, `13m`,
`3h`, `2d`), sorted by most recent activity.

```
STATUS    AGENT     TMUX        ACTIVE  NAME
working  opencode albo:7.0   now     sessions-ls tmux session picker  ~/self/sessions-ls
awaiting claude   pausa:4.1  6h      Sincronización de datos del tablero  ~/work/pausa/all
```

## Statuses

| status     | meaning                                                  |
| ---------- | -------------------------------------------------------- |
| `working`  | the agent is busy (tool running / generating)             |
| `awaiting` | last turn finished, it is waiting for your next message   |
| `question` | the agent asked you a question, the dialog is on screen    |
| `approval` | a permission prompt is on screen, the agent is blocked    |
| `unknown`  | process found but its session could not be read           |

## How it works

* **Panes**: `tmux list-panes -a` gives pane id, pid, title and cwd.
* **Processes**: `ps` finds interactive `opencode` / `claude` / `pi` processes
  and maps them to a pane through their parent chain (`TMUX_PANE` as a
  fallback).
* **opencode sessions**: read-only SQLite on
  `~/.local/share/opencode/opencode.db` (`session_v2`). The pane title is
  `OC | <session title>`, so the title (plus the pane cwd) identifies the
  session; `time_busy` / `time_idle` give its status.
* **claude sessions**: transcripts in `~/.claude/projects/<munged-cwd>/*.jsonl`.
  The last `ai-title` entry matches the pane title; the last real transcript
  entry tells whether the turn ended.
* **pi sessions**: JSONL files in `~/.pi/agent/sessions/--<munged-cwd>--/`.
  The header carries the id and cwd, `session_info` carries the name, and the
  last assistant message's `stopReason` tells whether the turn ended. The pane
  title is `π - <name> - <dir>` when the session has a name; without one, the
  newest session in the directory is shown as a marked guess when it is the
  only pi pane there (`pi -c` is invisible in `ps`: pi rewrites its argv).
* **prompts**: the bottom lines of the pane are checked for permission
  prompts (`approval`) and interactive question dialogs (`question`).

No dependencies beyond the Python 3 standard library.

## tmux binding

Bind it to a popup key, e.g. globally on `C-Space` with a fallback that keeps
Neovim's own `C-Space` mapping intact:

```tmux
bind -n C-Space if-shell -F '#{==:#{pane_current_command},nvim}' \
  'send-keys C-Space' \
  'display-popup -E -b rounded -w 90% -h 60% -T agents ~/bin/sessions-ls'
bind A display-popup -E -b rounded -w 90% -h 60% -T agents ~/bin/sessions-ls
```

`Enter` switches the client to the selected pane, whether it lives in the
current session or another one.

## Options

```
--plain, -l        print and exit
--json             JSON output
--header           header row in plain mode
--watch SECONDS    plain mode, reprint every N seconds
--interval SECONDS interactive refresh interval (default 1)
--count            tmux status-bar counters
```

Environment overrides: `SESSION_LS_OPENCODE_DB`, `SESSION_LS_CLAUDE_DIR`,
`SESSION_LS_PI_DIR`.

## Status bar counters

`sessions-ls --count` (or `sessions-ls count`) reuses the same discovery code
and prints the three counters (`3 W  1 B  4 I`) with their colors, for a tmux
`#()` segment. It is installed by `install.sh` and wired into `status-right` in
`.tmux.conf`; it prints nothing when no agent is running.

When the native collector is built (`~/self/sessions-ls/build/sl-fast`),
`sessions-ls` execs it for `count`/`--json`/`--plain` and gets several times
faster. `install.sh` links it as `~/bin/sl-fast` when present; otherwise the
Python path is used.
