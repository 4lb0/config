# Key bindings

# Emacs mode (otherwise zsh picks vi mode because EDITOR contains "vi")
bindkey -e

# Don't wait 400ms (default 40) after Esc/Alt before deciding the sequence
# ended. 10ms is enough on a local terminal and makes Esc feel instant.
KEYTIMEOUT=1

# [Ctrl-R] - search history backward. Supports patterns like 'git*push'.
bindkey '^R' history-incremental-pattern-search-backward
