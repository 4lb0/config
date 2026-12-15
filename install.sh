CONFIG_PATH=`pwd`

mkdir -p ~/.config/nvim/plugin
ln -sf $CONFIG_PATH/init.vim ~/.config/nvim/init.vim
mkdir -p ~/.config/nvim/lua/
for f in $CONFIG_PATH/lua/*.lua; do
  ln -sf "$f" ~/.config/nvim/lua/
done
ln -sf $CONFIG_PATH/mapping-tips.lua ~/.config/nvim/plugin/mapping-tips.lua
ln -sf $CONFIG_PATH/.zshrc ~/.zshrc
ln -sf $CONFIG_PATH/.gitconfig ~/.gitconfig
ln -sf $CONFIG_PATH/.tmux.conf ~/.tmux.conf
ln -sf $CONFIG_PATH/.p10k.zsh ~/.p10k.zsh
[ -L ~/.local/share/konsole ] && rm ~/.local/share/konsole
ln -sf $CONFIG_PATH/konsole ~/.local/share/konsole
# iTerm2 (macOS) can't follow a symlinked plist in ~/Library/Preferences, so use
# its built-in custom preferences folder feature pointed at the repo instead.
if command -v defaults >/dev/null 2>&1; then
  mkdir -p "$CONFIG_PATH/iterm2"
  defaults write com.googlecode.iterm2 PrefsCustomFolder -string "$CONFIG_PATH/iterm2"
  defaults write com.googlecode.iterm2 LoadPrefsFromCustomFolder -bool true
  # Remove tmux-continuum's boot agent: it opens Terminal.app at login. iTerm2
  # starts tmux by itself through bin/tmux-attach (see .tmux.conf).
  launchctl bootout "gui/$(id -u)/Tmux.Start.plist" 2>/dev/null
  rm -f ~/Library/LaunchAgents/Tmux.Start.plist
fi
ln -sf $CONFIG_PATH/ssh_config ~/.ssh/config
ln -sf $CONFIG_PATH/.prettierrc ~/.prettierrc
mkdir -p ~/.config/opencode
ln -sf $CONFIG_PATH/opencode/opencode.json ~/.config/opencode/opencode.json
ln -sf $CONFIG_PATH/opencode/AGENTS.md ~/.config/opencode/AGENTS.md
ln -sf $CONFIG_PATH/opencode-tui.json ~/.config/opencode/cli.json
mkdir -p ~/.claude
ln -sf $CONFIG_PATH/opencode/AGENTS.md ~/.claude/CLAUDE.md
mkdir -p ~/.config/cliamp
ln -sf $CONFIG_PATH/cliamp.toml ~/.config/cliamp/config.toml
[ -L ~/.config/zsh ] && rm ~/.config/zsh
ln -sf $CONFIG_PATH/zsh ~/.config/zsh
mkdir -p ~/bin ~/.local/bin
ln -sfn $CONFIG_PATH/bin/sessions-ls ~/bin/sessions-ls
ln -sfn $CONFIG_PATH/bin/sessions-ls ~/bin/sl
ln -sfn $CONFIG_PATH/bin/sl-fast ~/bin/sl-fast
ln -sfn $CONFIG_PATH/bin/tlock ~/bin/tlock
ln -sfn $CONFIG_PATH/bin/tlock ~/.local/bin/tlock
ln -sfn $CONFIG_PATH/bin/tlock-monitor ~/bin/tlock-monitor
# sessions-count is now `sessions-ls count`; remove the old standalone script.
rm -f ~/bin/sessions-count
ln -sfn $CONFIG_PATH/bin/tmux-attach ~/bin/tmux-attach
# tmux-yank copia a traves de @override_copy_command (~/bin/clip-copy).
ln -sfn $CONFIG_PATH/bin/clip-copy ~/bin/clip-copy
ln -sfn $CONFIG_PATH/bin/tabs-ls ~/bin/tabs-ls

# bin/ contains OS-agnostic routers: they prefer the release installed under
# ~/.local/share/sessions-ls (the right binary for this OS/arch), then the
# development checkout under ~/self/sessions-ls. Build the checkout when it
# exists and no release is installed; otherwise fetch the release.
SL_REPO="$HOME/self/sessions-ls"
if [ ! -x "$HOME/.local/share/sessions-ls/sl-fast" ] \
   && [ -d "$SL_REPO" ] && [ ! -x "$SL_REPO/build/sl-fast" ]; then
  echo ""
  echo "==> Building sessions-ls from $SL_REPO..."
  make -C "$SL_REPO" >/dev/null 2>&1 \
    || echo "    build failed; Python fallback will be used"
fi
if [ ! -x "$HOME/.local/share/sessions-ls/sessions-ls" ] \
   && [ ! -f "$SL_REPO/sessions-ls" ]; then
  echo ""
  echo "==> Installing the sessions-ls release for this OS..."
  curl -fsSL https://raw.githubusercontent.com/4lb0/sessions-ls/main/install.sh | sh \
    || echo "    release install failed; install sessions-ls manually"
fi

TL_REPO="$HOME/self/tlock"
if [ ! -x "$HOME/.local/share/tlock/tlock" ] \
   && [ -d "$TL_REPO" ] && [ ! -x "$TL_REPO/build/tlock" ]; then
  echo ""
  echo "==> Building tlock from $TL_REPO..."
  make -C "$TL_REPO" >/dev/null 2>&1 \
    || echo "    build failed; Python fallback will be used"
fi
if [ ! -x "$HOME/.local/share/tlock/tlock" ] \
   && [ ! -x "$TL_REPO/tlock" ] && [ ! -x "$HOME/.local/share/sessions-ls/tlock" ]; then
  echo ""
  echo "==> Installing the tlock release for this OS..."
  curl -fsSL https://raw.githubusercontent.com/4lb0/tlock/main/install.sh | sh \
    || echo "    release install failed; install tlock manually"
fi

if ! command -v pase >/dev/null 2>&1 && command -v pipx >/dev/null 2>&1; then
  echo ""
  echo "==> Installing pase with pipx..."
  pipx install git+https://github.com/4lb0/pase \
    || echo "    pipx install failed; install pase manually"
fi

P10K_DIR="$HOME/.powerlevel10k"
P10K_REPO="https://github.com/romkatv/powerlevel10k.git"

if [ -d "$P10K_DIR/.git" ]; then
  git -C "$P10K_DIR" pull --ff-only
else
  git clone --depth=1 "$P10K_REPO" "$P10K_DIR"
fi

touch ~/.ssh/private_config

# conform.nvim uses prettier for Markdown/JSON/YAML/CSS/HTML/TS.
if ! command -v prettier >/dev/null 2>&1; then
  echo ""
  echo "==> Installing prettier..."
  if command -v brew >/dev/null 2>&1; then
    brew install prettier
  elif command -v npm >/dev/null 2>&1; then
    npm install -g prettier
  fi
fi

# mason.nvim needs Node.js for the npm-based language servers.
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "==> Installing Node.js for mason.nvim..."
  if command -v brew >/dev/null 2>&1; then
    brew install node
  elif command -v apt >/dev/null 2>&1; then
    sudo apt-get update && sudo apt-get install -y nodejs npm
  fi
fi
