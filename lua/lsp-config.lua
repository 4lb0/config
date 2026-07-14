local M = {}

local function get_diagnostic_counts(bufnr)
  local errors, warnings, info, hints = 0, 0, 0, 0
  for _, d in ipairs(vim.diagnostic.get(bufnr)) do
    if d.severity == vim.diagnostic.severity.ERROR then
      errors = errors + 1
    elseif d.severity == vim.diagnostic.severity.WARN then
      warnings = warnings + 1
    elseif d.severity == vim.diagnostic.severity.INFO then
      info = info + 1
    elseif d.severity == vim.diagnostic.severity.HINT then
      hints = hints + 1
    end
  end
  return errors, warnings, info, hints
end

function _G.LspStatus()
  local errors, warnings, info, hints = get_diagnostic_counts(0)
  local parts = {}
  if errors > 0 then table.insert(parts, 'E:' .. errors) end
  if warnings > 0 then table.insert(parts, 'W:' .. warnings) end
  if info > 0 then table.insert(parts, 'I:' .. info) end
  if hints > 0 then table.insert(parts, 'H:' .. hints) end
  return #parts > 0 and table.concat(parts, ' ') or ''
end

function _G.LspCurrentFunction()
  local bufnr = vim.api.nvim_get_current_buf()
  local clients = vim.lsp.get_clients({ bufnr = bufnr, method = 'textDocument/documentSymbol' })
  if #clients == 0 then
    return ''
  end

  local params = vim.lsp.util.make_position_params(0, clients[1].offset_encoding)
  local ok, results = pcall(vim.lsp.buf_request_sync, bufnr, 'textDocument/documentSymbol', params, 100)
  if not ok or not results then
    return ''
  end

  local cursor = vim.api.nvim_win_get_cursor(0)
  local line = cursor[1] - 1
  local col = cursor[2]

  local function find_symbol(symbols)
    for _, sym in ipairs(symbols) do
      local range = sym.selectionRange or sym.range or (sym.location and sym.location.range)
      if range then
        local sl, el = range.start.line, range['end'].line
        local sc, ec = range.start.character, range['end'].character
        if line >= sl and line <= el and not (line == sl and col < sc) and not (line == el and col > ec) then
          local kind = sym.kind or 0
          if vim.tbl_contains({ 12, 6, 9, 5, 11, 2 }, kind) then
            return sym.name
          end
          if sym.children then
            local child = find_symbol(sym.children)
            if child then
              return child
            end
          end
        end
      end
    end
    return nil
  end

  for _, result in pairs(results) do
    if result.result then
      local r = result.result
      local symbol_list = type(r) == 'table' and (#r > 0 and r or { r }) or {}
      local sym = find_symbol(symbol_list)
      if sym then
        return sym
      end
    end
  end
  return ''
end

local function setup_mason()
  require('mason').setup()
  require('mason-lspconfig').setup({
    ensure_installed = { 'pyright', 'ts_ls', 'html', 'cssls', 'clangd', 'marksman' },
    automatic_installation = true,
  })
end

local function setup_lsp()
  require('lspconfig')
  local capabilities = require('cmp_nvim_lsp').default_capabilities()

  vim.lsp.config('*', { capabilities = capabilities })

  local servers = { 'pyright', 'ts_ls', 'html', 'cssls', 'clangd', 'marksman' }
  for _, server in ipairs(servers) do
    vim.lsp.enable(server)
  end

  vim.lsp.config('bialet_lsp', {
    cmd = { 'bialet-lsp' },
    filetypes = { 'bialet', 'wren' },
    root_markers = { '.git' },
  })
  if vim.fn.executable('bialet-lsp') == 1 then
    vim.lsp.enable('bialet_lsp')
  end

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
    end,
  })

  vim.api.nvim_create_augroup('LspDocHighlight', { clear = true })
  vim.api.nvim_create_autocmd('CursorHold', {
    group = 'LspDocHighlight',
    callback = function()
      local clients = vim.lsp.get_clients({ bufnr = 0, method = 'textDocument/documentHighlight' })
      if #clients > 0 then
        vim.lsp.buf.document_highlight()
      end
    end,
  })
  vim.api.nvim_create_autocmd('CursorMoved', {
    group = 'LspDocHighlight',
    callback = vim.lsp.buf.clear_references,
  })

  vim.keymap.set('n', '<Space>a', vim.diagnostic.setloclist, { silent = true })
  vim.keymap.set('n', '<Space>o', function()
    vim.lsp.buf.document_symbol()
  end, { silent = true })
  vim.keymap.set('n', '<Space>s', function()
    vim.lsp.buf.workspace_symbol()
  end, { silent = true })
  vim.keymap.set('n', '<C-space>', '<cmd>LspInfo<CR>', { silent = true })
  vim.keymap.set('n', '[d', vim.diagnostic.goto_prev, { silent = true })
  vim.keymap.set('n', ']d', vim.diagnostic.goto_next, { silent = true })

  vim.api.nvim_create_user_command('Format', function()
    vim.lsp.buf.format({ async = true })
  end, {})
end

local function setup_cmp()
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
      ghost_text = true,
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
  setup_lsp()
end

return M
