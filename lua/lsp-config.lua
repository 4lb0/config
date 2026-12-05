-- Native Neovim LSP setup (replaces coc.nvim).
-- Servers and tools are installed by mason; this file only wires them up.

local M = {}

local SERVERS = {
  'ts_ls',
  'eslint',
  'jsonls',
  'cssls',
  'html',
  'yamlls',
  'pyright',
  'clangd',
  'intelephense',
  'bashls',
  'tailwindcss',
  'marksman',
}

-- Diagnostics statusline -----------------------------------------------------

function _G.LspStatus()
  if not vim.diagnostic.count then
    return ''
  end
  local counts = vim.diagnostic.count(0)
  local labels = {
    { vim.diagnostic.severity.ERROR, 'E' },
    { vim.diagnostic.severity.WARN, 'W' },
    { vim.diagnostic.severity.INFO, 'I' },
    { vim.diagnostic.severity.HINT, 'H' },
  }
  local parts = {}
  for _, item in ipairs(labels) do
    local n = counts[item[1]]
    if n and n > 0 then
      parts[#parts + 1] = item[2] .. ':' .. n
    end
  end
  return table.concat(parts, ' ')
end

-- Current function -----------------------------------------------------------
-- Cached: documentSymbol is requested asynchronously on CursorHold. Doing it
-- synchronously from the statusline (as coc did) blocks every redraw.

local function find_symbol(symbols, line, col)
  for _, sym in ipairs(symbols or {}) do
    local range = sym.range or sym.selectionRange or (sym.location and sym.location.range)
    if range then
      local s, e = range.start, range['end']
      if line >= s.line and line <= e.line
        and not (line == s.line and col < s.character)
        and not (line == e.line and col > e.character) then
        if (vim.list_contains or vim.tbl_contains)({ 12, 6, 9, 5, 11, 2 }, sym.kind or 0) then
          return sym.name
        end
        local child = find_symbol(sym.children, line, col)
        if child then
          return child
        end
      end
    end
  end
end

local function update_current_function()
  local buf = vim.api.nvim_get_current_buf()
  local win = vim.api.nvim_get_current_win()
  local clients = vim.lsp.get_clients({ bufnr = buf, method = 'textDocument/documentSymbol' })
  if #clients == 0 then
    vim.b[buf].lsp_current_function = ''
    return
  end

  local cursor = vim.api.nvim_win_get_cursor(win)
  -- CursorHold fires after every idle period; don't re-request documentSymbol
  -- while the cursor stays on the same line.
  if vim.b[buf].lsp_current_function_line == cursor[1] and vim.b[buf].lsp_current_function ~= nil then
    return
  end
  vim.b[buf].lsp_current_function_line = cursor[1]

  local params = vim.lsp.util.make_position_params(win, clients[1].offset_encoding)
  vim.lsp.buf_request(buf, 'textDocument/documentSymbol', params, function(_, result)
    if not vim.api.nvim_buf_is_valid(buf) then
      return
    end
    vim.b[buf].lsp_current_function = find_symbol(result or {}, cursor[1] - 1, cursor[2]) or ''
    pcall(vim.cmd, 'redrawstatus')
  end)
end

function _G.LspCurrentFunction()
  return vim.b.lsp_current_function or ''
end

-- Setup ----------------------------------------------------------------------

local function setup_mason()
  vim.env.PATH = vim.fn.stdpath('data') .. '/mason/bin:' .. vim.env.PATH

  local ok, mason = pcall(require, 'mason')
  if not ok then
    return
  end
  mason.setup()

  local ok2, ml = pcall(require, 'mason-lspconfig')
  if ok2 then
    ml.setup({
      ensure_installed = SERVERS,
      automatic_installation = true,
    })
  end
end

local function setup_format()
  local ok, conform = pcall(require, 'conform')
  if not ok then
    return
  end
  conform.setup({
    formatters_by_ft = {
      markdown = { 'prettier' },
      ['markdown.mdx'] = { 'prettier' },
      json = { 'prettier' },
      jsonc = { 'prettier' },
      yaml = { 'prettier' },
      css = { 'prettier' },
      scss = { 'prettier' },
      less = { 'prettier' },
      html = { 'prettier' },
      javascript = { 'prettier' },
      javascriptreact = { 'prettier' },
      typescript = { 'prettier' },
      typescriptreact = { 'prettier' },
      vue = { 'prettier' },
      graphql = { 'prettier' },
    },
  })
end

local function setup_lsp()
  local capabilities = require('cmp_nvim_lsp').default_capabilities()

  -- ts_ls needs a TypeScript install. Prefer the project's own; fall back to
  -- the one mason ships with typescript-language-server (what coc bundled).
  local ts_server = vim.fn.stdpath('data') .. '/mason/packages/typescript-language-server/node_modules/typescript/lib/tsserver.js'
  local per_server = {}
  if vim.fn.filereadable(ts_server) == 1 then
    per_server.ts_ls = { init_options = { tsserver = { path = vim.fn.fnamemodify(ts_server, ':h') } } }
  end

  for _, name in ipairs(SERVERS) do
    vim.lsp.config(name, vim.tbl_deep_extend('force', { capabilities = capabilities }, per_server[name] or {}))
    vim.lsp.enable(name)
  end

  -- bialet-lsp is a local binary, not a mason package.
  if vim.fn.executable('bialet-lsp') == 1 then
    vim.lsp.config('bialet_lsp', {
      cmd = { 'bialet-lsp' },
      filetypes = { 'bialet', 'wren' },
      root_markers = { '.git' },
    })
    vim.lsp.enable('bialet_lsp')
  end

  vim.diagnostic.config({
    update_in_insert = false,
    severity_sort = true,
    virtual_text = true,
  })

  vim.api.nvim_create_autocmd('DiagnosticChanged', {
    group = vim.api.nvim_create_augroup('UserLspStatus', { clear = true }),
    callback = function()
      pcall(vim.cmd, 'redrawstatus')
    end,
  })

  vim.api.nvim_create_autocmd('LspAttach', {
    group = vim.api.nvim_create_augroup('UserLspConfig', { clear = true }),
    callback = function(args)
      local buf = args.buf
      local opts = { buffer = buf, silent = true }
      vim.keymap.set('n', 'ga', vim.lsp.buf.code_action, opts)
      vim.keymap.set('n', 'gd', vim.lsp.buf.definition, opts)
      vim.keymap.set('n', 'gy', vim.lsp.buf.type_definition, opts)
      vim.keymap.set('n', 'gi', vim.lsp.buf.implementation, opts)
      vim.keymap.set('n', 'gr', vim.lsp.buf.references, opts)
      vim.keymap.set('n', '<F2>', vim.lsp.buf.rename, opts)
      vim.keymap.set('n', 'K', vim.lsp.buf.hover, opts)
      vim.keymap.set('n', 'qf', function()
        vim.lsp.buf.code_action({ context = { only = { 'quickfix' } } })
      end, opts)
      vim.bo[buf].omnifunc = 'v:lua.vim.lsp.omnifunc'
      vim.schedule(update_current_function)
    end,
  })

  vim.api.nvim_create_autocmd({ 'CursorHold', 'BufEnter' }, {
    group = vim.api.nvim_create_augroup('LspContext', { clear = true }),
    callback = update_current_function,
  })

  vim.api.nvim_create_autocmd('CursorHold', {
    group = vim.api.nvim_create_augroup('LspDocHighlight', { clear = true }),
    callback = function()
      if #vim.lsp.get_clients({ bufnr = 0, method = 'textDocument/documentHighlight' }) > 0 then
        vim.lsp.buf.document_highlight()
      end
    end,
  })
  vim.api.nvim_create_autocmd('CursorMoved', {
    group = 'LspDocHighlight',
    callback = vim.lsp.buf.clear_references,
  })

  vim.keymap.set('n', '<Space>a', vim.diagnostic.setloclist, { silent = true })
  vim.keymap.set('n', '<Space>o', vim.lsp.buf.document_symbol, { silent = true })
  vim.keymap.set('n', '<Space>s', vim.lsp.buf.workspace_symbol, { silent = true })
  vim.keymap.set('n', '<C-space>', '<cmd>LspInfo<CR>', { silent = true })
  vim.keymap.set('n', '[d', vim.diagnostic.goto_prev, { silent = true })
  vim.keymap.set('n', ']d', vim.diagnostic.goto_next, { silent = true })

  -- nvim-lspconfig 2.x dropped :LspInfo; keep the mapping useful.
  if vim.fn.exists(':LspInfo') ~= 2 then
    vim.api.nvim_create_user_command('LspInfo', function()
      local clients = vim.lsp.get_clients({ bufnr = 0 })
      if #clients == 0 then
        vim.notify('No active LSP clients for this buffer', vim.log.levels.WARN)
        return
      end
      local lines = {}
      for _, c in ipairs(clients) do
        lines[#lines + 1] = string.format('%s (id %d) root=%s', c.name, c.id, c.config.root_dir or '-')
      end
      vim.notify(table.concat(lines, '\n'))
    end, {})
  end

  vim.api.nvim_create_user_command('Format', function()
    local ok, conform = pcall(require, 'conform')
    if ok then
      conform.format({ async = true, lsp_format = 'fallback' })
      return
    end
    local clients = vim.lsp.get_clients({ bufnr = 0, method = 'textDocument/formatting' })
    if #clients == 0 then
      vim.notify('No formatter for ' .. vim.bo.filetype, vim.log.levels.WARN)
      return
    end
    vim.lsp.buf.format({ async = true })
  end, {})
end

local function setup_cmp()
  vim.o.completeopt = 'menu,menuone,noselect'
  local cmp = require('cmp')
  local luasnip = require('luasnip')

  local has_words_before = function()
    local line, col = unpack(vim.api.nvim_win_get_cursor(0))
    return col ~= 0 and vim.api.nvim_buf_get_lines(0, line - 1, line, true)[1]:sub(col, col):match('%s') == nil
  end

  cmp.setup({
    snippet = {
      expand = function(args)
        luasnip.lsp_expand(args.body)
      end,
    },
    mapping = cmp.mapping.preset.insert({
      ['<C-Space>'] = cmp.mapping.complete(),
      ['<CR>'] = cmp.mapping.confirm({ select = true }),
      ['<Tab>'] = cmp.mapping(function(fallback)
        if cmp.visible() then
          cmp.select_next_item()
        elseif luasnip.expand_or_jumpable() then
          luasnip.expand_or_jump()
        elseif has_words_before() then
          cmp.complete()
        else
          fallback()
        end
      end, { 'i', 's' }),
      ['<S-Tab>'] = cmp.mapping(function(fallback)
        if cmp.visible() then
          cmp.select_prev_item()
        elseif luasnip.jumpable(-1) then
          luasnip.jump(-1)
        else
          fallback()
        end
      end, { 'i', 's' }),
    }),
    sources = cmp.config.sources({
      { name = 'nvim_lsp' },
      { name = 'luasnip' },
      { name = 'buffer' },
      { name = 'path' },
    }),
    experimental = {
      ghost_text = false,
    },
  })

  cmp.setup.cmdline(':', {
    mapping = cmp.mapping.preset.cmdline(),
    sources = cmp.config.sources({
      { name = 'path' },
      { name = 'cmdline' },
    }),
  })

  cmp.setup.cmdline('/', {
    mapping = cmp.mapping.preset.cmdline(),
    sources = {
      { name = 'buffer' },
    },
  })
end

function M.setup()
  vim.filetype.add({
    extension = {
      wren = 'wren',
    },
  })
  setup_mason()
  setup_cmp()
  setup_format()
  setup_lsp()
end

return M
