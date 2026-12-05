# Powerlevel10k instant prompt (must stay at the very top of .zshrc)
if [[ -r "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh" ]]; then
  source "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh"
fi

export DEFAULT_USER='albo'

export NPM_PACKAGES="$HOME/.npm_packages"
export PNPM_HOME="$HOME/.local/share/pnpm"
export CARGO_BIN="$HOME/.cargo/bin"

export PATH=$HOME/bin:$HOME/.local/bin:/usr/local/bin:$NPM_PACKAGES/bin:$PNPM_HOME:$CARGO_BIN:$PATH

# Scripts de desarrollo Pausa
export PATH="$PATH:$HOME/work/pausa/dev-utils/bin"
# opencode
export PATH="$HOME/.opencode/bin:$PATH"

# Every shell prepends the same directories again; collapse duplicates so PATH
# does not grow in nested shells and command lookups stay short.
path=(${(u)path})

# Zsh config (replaces oh-my-zsh, see zsh/README.md)
for f in keybindings completion directories history misc z; do
  source "$HOME/.config/zsh/$f.zsh"
done

# NVM setup (lazy). Sourcing nvm.sh costs ~200ms on every shell, and node
# already comes from Homebrew, so load it only when `nvm` is first used.
export NVM_DIR="$HOME/.nvm"
nvm() {
  unfunction nvm 2>/dev/null
  local f
  for f in /opt/homebrew/opt/nvm/nvm.sh /usr/local/opt/nvm/nvm.sh "$NVM_DIR/nvm.sh"; do
    [[ -s $f ]] && { source "$f" --no-use; break; }
  done
  (( $+functions[nvm] )) || { print -u2 'nvm: not installed'; return 127 }
  nvm "$@"
}

# User configuration
if [[ -n $SSH_CONNECTION ]]; then
  export EDITOR='vim'
else
  export EDITOR='nvim'
fi

if [ "$TERM" = "linux" ]; then
	printf %b '\e[40m' '\e[8]' # set default background to color 0 'dracula-bg'
	printf %b '\e[37m' '\e[8]' # set default foreground to color 7 'dracula-fg'
	printf %b '\e]P0282a36'    # redefine 'black'          as 'dracula-bg'
	printf %b '\e]P86272a4'    # redefine 'bright-black'   as 'dracula-comment'
	printf %b '\e]P1ff5555'    # redefine 'red'            as 'dracula-red'
	printf %b '\e]P9ff7777'    # redefine 'bright-red'     as '#ff7777'
	printf %b '\e]P250fa7b'    # redefine 'green'          as 'dracula-green'
	printf %b '\e]PA70fa9b'    # redefine 'bright-green'   as '#70fa9b'
	printf %b '\e]P3f1fa8c'    # redefine 'brown'          as 'dracula-yellow'
	printf %b '\e]PBffb86c'    # redefine 'bright-brown'   as 'dracula-orange'
	printf %b '\e]P4bd93f9'    # redefine 'blue'           as 'dracula-purple'
	printf %b '\e]PCcfa9ff'    # redefine 'bright-blue'    as '#cfa9ff'
	printf %b '\e]P5ff79c6'    # redefine 'magenta'        as 'dracula-pink'
	printf %b '\e]PDff88e8'    # redefine 'bright-magenta' as '#ff88e8'
	printf %b '\e]P68be9fd'    # redefine 'cyan'           as 'dracula-cyan'
	printf %b '\e]PE97e2ff'    # redefine 'bright-cyan'    as '#97e2ff'
	printf %b '\e]P7f8f8f2'    # redefine 'white'          as 'dracula-fg'
	printf %b '\e]PFffffff'    # redefine 'bright-white'   as '#ffffff'
	clear
fi

# Disable docker-compose suggestion https://github.com/docker/scan-cli-plugin/issues/149
export DOCKER_SCAN_SUGGEST=false

# Telemetry opt-out (tools installed here: claude, next, turbo, vercel, brew).
# Do NOT set DO_NOT_TRACK / DISABLE_TELEMETRY / DISABLE_NONESSENTIAL_TRAFFIC:
# Claude Code maps them to "no-telemetry", which also stops fetching the
# feature flags Remote Control depends on.
export NEXT_TELEMETRY_DISABLED=1         # Next.js
export TURBO_TELEMETRY_DISABLED=1        # Turborepo
export VERCEL_TELEMETRY_DISABLED=1       # Vercel CLI
export HOMEBREW_NO_ANALYTICS=1           # Homebrew

# Improve default
alias ag="ag --ignore \"*.bundle\" --ignore \"*.sql\" -i --color"
alias less="less -r"
alias df="df -h"
alias t="todo.sh"
alias p='pase tui'

# Git shortcuts
function gst { git status "$@" }
function gd { git diff "$@" }
function gp { git fetch --all && git pull --rebase "$@" }
function c { git add . && git commit -m "${*}" }

# Update everything in non-interactively
function upd {
  nvim --headless +PlugUpdate +qall
  command -v npm && npm install npm@latest -g && npm update -g
  command -v brew && brew update && brew upgrade -y && brew autoremove && brew cleanup
  command -v snap && sudo snap refresh
  command -v apt && sudo bash -c 'export DEBIAN_FRONTEND=noninteractive; apt update && apt dist-upgrade -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" && apt autoremove -y'
}

# Opens default editor with the files or with the changed git files if able.
function e {
  if [ $# -lt 1 ] && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    local -a editable
    local entry f
    local max=${E_MAX_FILES:-10}

    # Changed + untracked files only: porcelain already respects .gitignore
    # (including nested and global excludes). -z is safe for spaces/newlines.
    while IFS= read -r -d '' entry; do
      # Rename/copy entries are followed by the original path; skip it.
      if [[ ${entry[1]} == [RC] ]]; then
        IFS= read -r -d '' _
      fi
      f=${entry[4,-1]}
      [ -f "$f" ] || continue
      case $f in
        .DS_Store|*.DS_Store|.claude/*|*/.claude/*) continue ;;
      esac
      case $(file -b -i -- "$f") in
        *binary*) continue ;;
      esac
      editable+=("$f")
      (( ${#editable} >= max )) && break
    done < <(git status --porcelain -z --untracked-files=all)

    if (( ${#editable} > 0 )); then
      $EDITOR "${editable[@]}"
      return
    fi
  fi
  $EDITOR "$@"
}

# Start the project
function start() {
  if [[ -f "main.py" ]]; then
    fastapi dev main.py
  elif [[ -f "pnpm-lock.yaml" ]]; then
    pnpm dev
  else
    bialet dev
  fi
}


# Auto-activate Python venv on .venv folder
_venv_auto_activate() { [[ -f ".venv/bin/activate" && "$VIRTUAL_ENV" != "$PWD/.venv" ]] && source ".venv/bin/activate"; }
autoload -Uz add-zsh-hook
add-zsh-hook chpwd _venv_auto_activate
_venv_auto_activate

# Powerlevel10k prompt (replaces oh-my-zsh's agnoster theme, no per-prompt git subprocess spam)
source ~/.powerlevel10k/powerlevel10k.zsh-theme
[[ -f ~/.p10k.zsh ]] && source ~/.p10k.zsh
