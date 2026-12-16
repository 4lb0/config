# Config

Personal dotfiles for macOS and Ubuntu: zsh, tmux, Neovim, terminal emulators
(iTerm2 and Konsole) and the small tools I use to drive coding agents inside
tmux. `install.sh` symlinks everything from this repo into place, so editing a
file here edits the live config.

<img width="1392" height="910" alt="image" src="https://github.com/user-attachments/assets/b08e39f4-c7b0-44d9-8886-869a7cb494d5" />

## Apps

- **Terminal:** [Konsole](https://konsole.kde.org/), or
  [iTerm2](https://iterm2.com/) with [tmux](https://github.com/tmux/tmux/wiki)
- **Shell:** [zsh](https://www.zsh.org/) (no framework, see `zsh/`), with
  [Powerlevel10k](https://github.com/romkatv/powerlevel10k)
- **Editor:** [Neovim](https://neovim.io/)
- **Coding Agent Tool:** [OpenCode](https://opencode.ai/) and
  [Claude Code (cli)](https://github.com/anthropics/claude-code)
- **Multi-Agent Manager Tool:**
  [sessions-ls](https://github.com/4lb0/sessions-ls/), with
  [mateinate](https://github.com/4lb0/mateinate/)
- **Version control:** [git](https://git-scm.com/)
- **Browser:** [Firefox](https://firefox.com/)
- **Email client:** [Thunderbird](https://www.thunderbird.net/) or
  [macOS Mail](https://support.apple.com/guide/mail/welcome/mac)
- **Note taking:** [GitJournal](https://gitjournal.io/)
- **Music player:** [cliamp](https://github.com/bjarneo/cliamp)

## Prerequisites

- macOS or Linux with `zsh`, `git` and `curl`.
- The apps listed above, installed by hand; `install.sh` only links configs and
  installs the helper tools below.
- Optional, used when available in `PATH`: `make` (build local `sessions-ls` /
  `tlock` checkouts), `pipx` (install `pase`), `python3`, and `brew`, `npm` or
  `apt` (install `prettier` and Node.js for `mason.nvim`).

## Install

```bash
git clone git@github.com:4lb0/config.git ~/config
cd ~/config
./install.sh
```

`install.sh` can be re-run after a `git pull`. It:

- Symlinks the configs into place: `.zshrc`, `zsh/`, `.gitconfig`, `.tmux.conf`,
  `.p10k.zsh`, `ssh_config`, `.prettierrc`, `init.vim` + `lua/` +
  `mapping-tips.lua` (Neovim), `konsole/`, `cliamp.toml`,
  `opencode/opencode.json`, `opencode/AGENTS.md` (also as `~/.claude/CLAUDE.md`)
  and `opencode-tui.json` (as `~/.config/opencode/cli.json`).
- On macOS, points iTerm2's custom preferences folder at `iterm2/` and removes
  tmux-continuum's login agent; iTerm2 starts tmux itself through
  `bin/tmux-attach`.
- Links the router scripts in `bin/` into `~/bin` (`sessions-ls`, `sl`,
  `sl-fast`, `tlock`, `tlock-monitor`, `tmux-attach`, `clip-copy`, `tabs-ls`)
  and `tlock` into `~/.local/bin`.
- Clones or fast-forwards Powerlevel10k in `~/.powerlevel10k`.
- Installs the `sessions-ls` and `tlock` releases for this OS under
  `~/.local/share/` (building the `~/self/` checkouts when present), installs
  `pase` with `pipx` from `4lb0/pase`, and installs `prettier` and Node.js when
  missing.

## Usage

```bash
sessions-ls        # interactive tmux agent picker, refreshes every second
sl                 # same as sessions-ls
sessions-ls --json # machine-readable listing
tabs-ls            # picker over every tmux window across sessions
tlock pytest       # run a test runner under the memory lock
pase tui           # alias: p
```

Plain output of `sessions-ls` looks like:

```text
STATUS     AGENT     TMUX       ACTIVE  NAME
working    opencode  albo:7.0   now     sessions-ls tmux session picker  ~/self/sessions-ls
awaiting   claude    pausa:4.1  6h      Sincronización de datos del tablero  ~/work/pausa/all
```

`bin/` scripts are OS-agnostic routers: at runtime they pick the release in
`~/.local/share/sessions-ls` (or `~/.local/share/tlock`), then the development
checkout in `~/self/`, and install or build whatever is missing. `sync-live`
syncs the dotfiles from the `live@` host (`sync-live --watch` keeps it running).

## Work apps

- `isworkingtime.sh` — exits 0 outside work hours and 1 during them (Monday to
  Friday, 07:00–17:00).
- `runworkapps.sh` — launches Firefox, Konsole, Slack, Thunderbird, Standard
  Notes and Google Chat (snap paths, Ubuntu).
- `startupworkapps.sh` — login hook: runs `runworkapps.sh` only when
  `isworkingtime.sh` reports work time.

## Documentation

- [`bin/README.md`](bin/README.md) — sessions-ls statuses, options and tmux
  binding.
- [`zsh/README.md`](zsh/README.md) — how `zsh/` replaces oh-my-zsh and what was
  dropped.
- [`auth-backup/README.md`](auth-backup/README.md) — local encrypted backup of
  Google Authenticator accounts from QR exports.

## Theme

The color palette is provided by [Dracula PRO](https://draculatheme.com).

My prefered monospaced font is
[JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), previously used
[Cascadia Code PL Regular](https://github.com/microsoft/cascadia-code).

iTerm2 preferences live in `iterm2/` and are kept in sync through iTerm2's
custom preferences folder (configured by `install.sh`).

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2014 Rodrigo Arce.
