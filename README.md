# Config

This repository contains my set up. I use Ubuntu and macOS on a daily basis.

<img width="1392" height="910" alt="image" src="https://github.com/user-attachments/assets/b08e39f4-c7b0-44d9-8886-869a7cb494d5" />

## Apps

- **Terminal:** [Konsole](https://konsole.kde.org/), or
  [iTerm2](https://iterm2.com/) with [tmux](https://github.com/tmux/tmux/wiki)
- **Shell:** [zsh](https://www.zsh.org/) (no framework, see `zsh/`), with
  [Powerlevel10k](https://github.com/romkatv/powerlevel10k)
- **Editor:** [Neovim](https://neovim.io/)
- **Coding Agent Tool:** [OpenCode](https://opencode.ai/) and
  [Claude Code (cli)](https://claude.ai/code)
- **Multi-Agent Manager Tool:**
  [sessions-ls](https://github.com/4lb0/sessions-ls/), with
  [mateinate](https://github.com/4lb0/mateinate/)
- **Version control:** [git](https://git-scm.com/)
- **Browser:** [Firefox](https://firefox.com/)
- **Email client:** [Thunderbird](https://www.thunderbird.net/) or
  [macOS Mail](https://support.apple.com/guide/mail/welcome/mac)
- **Note taking:** [GitJournal](https://gitjournal.io/)
- **Music player:** [cliamp](https://github.com/bjarneo/cliamp)

## Binaries

`install.sh` links the `bin/` routers into `~/bin` (and `tlock` into
`~/.local/bin`). At runtime they use the sessions-ls release installed for this
OS in `~/.local/share/sessions-ls`, then the `~/self/sessions-ls` checkout, and
install or build whichever is missing. `tlock`/`tlock-monitor` come from their
own release in `~/.local/share/tlock` or `~/self/tlock`, and `pase` is installed
with `pipx` from `4lb0/pase`.

## Theme

The color palette is provided by [Dracula PRO](https://draculatheme.com).

My prefered monospaced font is
[JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), previously used
[Cascadia Code PL Regular](https://github.com/microsoft/cascadia-code).

## Install

First install the used apps follow the set up provided in their links, then run

```bash
git clone git@github.com:4lb0/config.git ~/config
cd ~/config
./install.sh
```

iTerm2 preferences live in `iterm2/` and are kept in sync through iTerm2's
custom preferences folder (configured by `install.sh`).
