<!-- markdownlint-disable MD024 -->

# Changelog

All notable changes to the RangeLink VS Code extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Cline Integration** - Paste destination for Cline, a popular community-driven AI coding assistant (formerly Claude Dev) (#551)
  - Automatically inserts links and selected text directly into Cline's chat
  - Requires the [Cline](https://marketplace.visualstudio.com/items?itemName=saoudrizwan.claude-dev) extension (`saoudrizwan.claude-dev`)
  - Configurable cold-start timing: `rangelink.destinations.cline.coldStartDelayMs` (default: `1500`) and `rangelink.destinations.cline.coldRefocusIntervalMs` (default: `300`)
  - Focus handling now supports running a sequence of commands, so jump-to-destination (R-J) lands directly in Cline's chat input rather than just its panel, even on a cold start
- **Text Fragment Links** — reference a block of text instead of a line range, using the browser-standard text fragment grammar: `recipes/baking/chickenpie.ts:~:text=Preheat%20the%20oven`. Because the link names the words rather than the lines, it keeps pointing at the same code after edits shift the lines above it. (#757)
  - Select text and press `Cmd+R Cmd+H` / `Ctrl+R Ctrl+H` to send the text fragment link to your bound destination, or `Cmd+R Cmd+Alt+C` / `Ctrl+R Ctrl+Alt+C` to copy it. Adding `Shift` to either shortcut uses an absolute path. All four are also in the editor right-click menu.
  - Generating a text fragment link requires a selection that resolves to one place in its file, and the selection must start and end on word boundaries. A repeated, partial-word, or multi-block selection is refused with an error. Context-aware generation with surrounding-text and range terms is planned in https://github.com/couimet/rangeLink/issues/763 to lift this limitation when the repeated copies have different surrounding context.
  - Clicking a text fragment link — in an editor, in a terminal, or in an AI assistant's chat — selects exactly the target text. If the text is missing from the file, appears more than once, or appears more often than the matcher reports, RangeLink shows a warning and leaves your selection alone rather than guessing which occurrence you meant. (#758)
- **Auto-unbind when a bound file is renamed**, matching the file-deleted behavior. Renaming a bound file in the Explorer now auto-unbinds with a status bar message and warning toast showing the before/after paths. (#613)
- **Keyboard-only use of the dirty-buffer dialog** — the **Save & Generate** / **Save & Send** action is focused by default, so **Enter** saves and continues, and **Escape** cancels. On Linux and Windows, **Tab** then **Enter** continues without saving. On macOS, click the second action, because the modal ignores Tab. (#732)

### Changed

- **Single status bar message when binding and sending in one step via the destination picker**, instead of two back-to-back messages. The merged message reads "Bound to &lt;destination&gt; — &lt;link&gt; sent". (#621)
- **Improved warning message when a bare file path doesn't exist on disk** — changed from "Cannot find file" to "File does not exist at" to distinguish benign detection from failed navigation. (#685)
- **The `rangelink.warnOnDirtyBuffer` boolean setting is replaced by `rangelink.unsavedFile.action`** — `prompt` (default) shows the dirty-buffer dialog, `saveAndContinue` auto-saves and continues without a dialog, `continueAnyway` continues without saving. Existing `warnOnDirtyBuffer` values migrate automatically with a one-time conversion toast. (#732)

### Fixed

- **Text fragment generation now uses the same matcher as text fragment navigation** — RangeLink now refuses a selection that starts or ends in the middle of a word, and shows a clear error message. Previously RangeLink produced a link that navigation could not follow. RangeLink now also generates a link when another occurrence of the selection differs only by case. (#766)
- **Smart padding now applies when sending links to AI assistant chats** (Claude Code, Cursor, GitHub Copilot, Gemini, Cline) — the padded link is staged on the clipboard for the assistant's paste, then the raw link is restored. Previously AI assistant paste received the unpadded clipboard, so the spacing around the RangeLink was dropped. (#551)
- **R-F (paste current file path) now works for any active tab that maps to a file** — image previews, notebooks, and diff views — not just text editors. (#643)
- **RangeLinks inside parentheses now navigate correctly** — `(path#Lx-Ly)` no longer includes the leading `(` in the file path, so navigation works instead of failing with "Cannot find file: (path...". Also applies to `[]`, `{}`, `<>` wrappers, and trailing sentence terminators. (#661, #666)
- **Generating a link from an empty selected line now works** — previously rejected as a zero-width selection, an empty line selection now correctly produces a `#L12` link. (#683)
- **Auto-unbind when a bound file is deleted from disk**, matching the existing terminal-close behavior. Deleting a bound file now triggers an auto-unbind with a status bar message and warning toast. Previously the binding survived and subsequent paste attempts would target a non-existent file. (#611)
- **RangeLink context menu items now appear in remote and virtual workspaces** — devcontainers, SSH remotes, WSL, Codespaces (`vscode-remote://`), and GitHub's web editor (`vscode-vfs://`). These URI schemes are now recognized as writable, so link-generation, paste-file-path, and bind commands appear in context menus where they were previously hidden. (#679) — Contributed by [@lourot](https://github.com/lourot). 🎉 First open-source contribution on the project!
- **RangeLinks to workspace-root files navigate again when a same-named file exists deeper in the workspace** — a bare-filename link now resolves to the exact root-level file first (after validating the link's range against it), instead of refusing navigation with a "Multiple files match" warning. When no root-level file exists and several files match, navigation now shows a picker to choose the target file instead of the old warning. (#715)

<!-- markdownlint-disable MD038 -->

## [2.0.0]

### Added

- **RangeLink Menu (R-M)** - Press `Cmd+R Cmd+M` (Mac) / `Ctrl+R Ctrl+M` (Win/Linux) or click the `🔗 RangeLink` status bar item to access ⚡ quick actions
  - Jump to Bound Destination (shows quick pick of available destinations when unbound)
  - Unbind Destination (when bound)
  - Go to Link
  - Show Version Info
- **Bind to Destination (R-D)** - Direct keybinding to open the destination picker and bind (#330)
  - **Keyboard shortcut:** `Cmd+R Cmd+D` (Mac) / `Ctrl+R Ctrl+D` (Win/Linux)
  - Shows all available destinations (terminals, text editors, AI assistants) in a single picker
  - Smart bind handles the already-bound case with a confirmation dialog
  - Also available via Command Palette as "RangeLink: Bind to Destination"
- **Terminal Picker** - Choose which terminal to bind to instead of auto-binding the active one (#255)
  - Command Palette "Bind to Terminal" shows a QuickPick list of eligible terminals
  - Active terminal marked with "active" badge, bound terminal marked with "bound" badge (dual badge "bound · active" when same terminal)
  - Terminals sorted: bound first, active second, rest in natural order — bound terminal never hidden behind "More terminals..."
  - Hidden IDE terminals (e.g., Cursor's background terminal) are automatically filtered out
  - Extension-managed pty terminals (Jest test runners, task runners, debug consoles, etc.) are filtered out across every entry point — picker, context-menu "Bind Here", and the "Bind to Terminal" command — so you can only target shell terminals that actually accept input (#592)
  - Configurable inline threshold: `rangelink.terminalPicker.maxInline` (default: `5`)
  - When more terminals than the threshold exist, extras collapse into "More terminals..." which opens a secondary picker
  - Escaping the secondary picker returns to the destination picker
  - Terminal picker also appears inline in the **RangeLink Menu** (`R-M`) and destination picker when unbound
- **File Picker** - Choose a specific open file as text editor destination (#355, #356)
  - Open files appear as individual items inline in the destination picker; active file (frontmost tab) per tab group shown first
  - Bound file marked with "bound" badge and sorted to the top
  - Files with duplicate names show path disambiguation
  - When more open files exist beyond the inline list, extras collapse into "More files..." which opens a secondary picker
  - Secondary picker organizes all open files into "Active Files" section + per-"Tab Group N" sections
  - Escaping the secondary picker returns to the destination picker
- **Gemini Code Assist Integration** - Paste destination for Google's Gemini Code Assist (#529)
  - Automatically inserts links and selected text directly into Gemini Code Assist
  - Requires [Gemini Code Assist](https://marketplace.visualstudio.com/items?itemName=Google.geminicodeassist) extension (`Google.geminicodeassist`)
  - Configurable cold-start timing: `rangelink.destinations.gemini.coldStartDelayMs` (default: `2500`) and `rangelink.destinations.gemini.coldRefocusIntervalMs` (default: `300`) — tune for your machine's speed; increase the delay on slower hardware if the initial paste after binding silently fails to reach the Gemini panel
- **Custom AI Assistants** - Connect RangeLink to any AI tool with a VS Code extension (#500)
  - New setting `rangelink.customAiAssistants`: three-tier command schema — `insertCommands` (direct text delivery), `focusAndPasteCommands` (focus + auto-paste), `focusCommands` (focus + manual paste toast)
  - Custom assistants appear in the destination picker (R-D) alongside built-in destinations
  - Lazy tier resolution: RangeLink checks which commands are registered on first use and caches the winning tier — no per-operation overhead
  - Override built-in assistants (Cursor, Claude Code, Copilot) via config with automatic fallback to hardcoded commands
  - `${content}` template interpolation for insert commands with non-standard argument formats
- **Claude Code Cold-Start Timing** - Configurable cold-start settings for the Claude Code Extension destination
  - `rangelink.destinations.claudeCode.coldStartDelayMs` (default: `2500`) and `rangelink.destinations.claudeCode.coldRefocusIntervalMs` (default: `300`) — tune for your machine's speed; increase the delay on slower hardware if the initial paste after binding silently fails to reach the Claude Code panel
- **Release Notifier** - Once-per-upgrade notification so new versions don't go unnoticed (#525)
  - On upgrade, shows "RangeLink updated to vX.Y.Z. See what changed!" with "What's New" and "Skip for this version" buttons
  - "What's New" opens the GitHub releases page; "Skip for this version" silences without opening the browser
  - Dismissing (X) is temporary — the notification reappears on the next activation until you act
- **Clipboard Preservation** - RangeLink no longer silently overwrites your clipboard (#353)
  - New setting `rangelink.clipboard.preserve` (`"always"` | `"never"`, default: `"always"`)
  - Under `"always"`, your prior clipboard content is saved before each transport operation (R-L, R-V, R-F, AI assistant paste, terminal paste) and restored afterward — your clipboard is only permanently overwritten when you explicitly ask for it (R-C)
  - Under `"never"`, your clipboard always contains the last RangeLink output (previous behavior)
- **Send File Path Commands** - Send file paths directly to bound destinations (#243)
  - **Context menu commands** - See "Context Menu Integrations" section below for full details
  - **Command palette commands** - For the currently active editor
    - "Send Current File Path" - Sends workspace-relative path (default)
    - "Send Current File Path (Absolute)" - Sends absolute path
  - **Keyboard shortcuts** - `Cmd+R Cmd+F` for relative, `Cmd+R Cmd+Shift+F` for absolute
  - **Shell-safe quoting** - Paths with special characters (spaces, parentheses, etc.) are automatically wrapped in single quotes when sent to any destination, matching Cursor's drag-drop behavior. Clipboard retains the unquoted path.
  - Includes separate `smartPadding.pasteFilePath` setting (default: `both`) for controlling whitespace around pasted paths
  - Copies to clipboard + sends to bound destination (like other send commands)
  - Shows quick pick to bind a destination when unbound
- **Context Menu Integrations** - Right-click access to RangeLink commands (#73, #243, #246)
  - **Explorer** (right-click on files):
    - "RangeLink: Send File Path" - Send absolute path to bound destination
    - "RangeLink: Send Relative File Path" - Send relative path to bound destination
    - "RangeLink: Bind Here" - Open file and bind it as text editor destination (#247)
    - "RangeLink: Unbind" - Unbind current destination (when bound, files only)
  - **Editor Tab** (right-click on tabs):
    - "RangeLink: Send File Path" - Send absolute path to bound destination
    - "RangeLink: Send Relative File Path" - Send relative path to bound destination
    - "RangeLink: Bind Here" - Bind this editor as destination (file/untitled only)
    - "RangeLink: Unbind" - Unbind current destination (when bound)
  - **Editor Content** (right-click inside editor):
    - "RangeLink: Send RangeLink" - Send relative path link to destination (has selection)
    - "RangeLink: Send RangeLink (Absolute)" - Send absolute path link to destination (has selection)
    - "RangeLink: Send Portable Link" - Send BYOD portable link to destination (has selection)
    - "RangeLink: Send Portable Link (Absolute)" - Send BYOD portable link to destination (has selection)
    - "RangeLink: Send Selected Text" - Send selected text to bound destination (has selection)
    - ─── _visual separator_ ───
    - "RangeLink: Send This File's Path" - Send absolute path to bound destination
    - "RangeLink: Send This File's Relative Path" - Send relative path to bound destination
    - "RangeLink: Bind Here" - Bind this editor as destination (file/untitled only)
    - "RangeLink: Unbind" - Unbind current destination (when bound)
  - **Terminal Tab** (right-click on tabs):
    - "RangeLink: Bind Here" - Bind this terminal as destination
    - "RangeLink: Unbind" - Unbind current destination (when bound)
  - **Terminal Content** (right-click inside terminal):
    - "RangeLink: Send Selected Text" - Send the selected terminal text to the bound destination (hidden when the terminal IS the bound destination; opens the destination picker if nothing is bound)
    - "RangeLink: Bind Here" - Bind this terminal as destination
    - "RangeLink: Unbind" - Unbind current destination (when bound)
- **Navigation clamping feedback** - Navigation now warns when a link points beyond file boundaries instead of silently landing at the nearest valid position
- **Navigation toast settings** - Control which toasts appear after clicking a RangeLink (#54)
  - `rangelink.navigation.showNavigatedToast` (default: `true`) — suppress the "Navigated to …" info toast for a quieter workflow
  - `rangelink.navigation.showClampingWarning` (default: `true`) — suppress the clamping warning when navigation is adjusted to file boundaries
  - Navigation itself is unaffected — only the feedback toasts are controlled
- **Dirty Buffer Warning** - Warning when generating a link from a file with unsaved changes (#298)
  - Shows a dialog with options: "Save & Generate", "Generate Anyway", or dismiss to abort
  - Controlled by `rangelink.warnOnDirtyBuffer` setting (default: `true`)
  - Helps avoid creating links that may point to incorrect positions after the file is saved
  - Also applies to Send File Path (R-F) commands — warns when the file has unsaved changes that may cause the AI tool to read stale content from disk (#513)
- **Send Terminal Selection (R-V)** - Send terminal text to your bound destination (#331)
  - **Keyboard shortcut:** `Cmd+R Cmd+V` (Mac) / `Ctrl+R Ctrl+V` (Win/Linux) when terminal has focus
  - Terminal context menu "Send Selection to Destination" entry when text is selected — opens the destination picker if nothing is bound
  - R-L and R-C gracefully guide users who press editor keybindings while in the terminal
- **Go to Link Command (R-G)** - Paste or type a RangeLink to go directly to that code location
  - **Keyboard shortcut:** `Cmd+R Cmd+G` (Mac) / `Ctrl+R Ctrl+G` (Win/Linux)
  - Supports all link formats: full paths, ranges, columns (e.g., `recipes/baking/chickenpie.ts#L3C14-L15C9`)
  - Also available via Command Palette and status bar menu for discoverability
- **Unbind (R-U)** - Keybinding to unbind the current destination (#348)
  - **Keyboard shortcut:** `Cmd+R Cmd+U` (Mac) / `Ctrl+R Ctrl+U` (Win/Linux)
  - Previously only accessible via Command Palette and context menus
- **Smart Padding settings documented** - All 4 `smartPadding.*` settings now in README Configuration section (#270)
- **Clickable File Paths** - Plain file paths in terminal output and editor documents are now clickable (#253)
  - `Cmd+click` (Mac) / `Ctrl+click` (Win/Linux) navigates directly to the file in the editor
  - Supports quoted paths with spaces (e.g., `"/path/with spaces/file.ts"`), absolute paths (`/path/to/file.ts`), relative paths (`./file.ts`, `../file.ts`), and tilde paths (`~/file.ts`)
  - Quoted path detection requires a file extension and excludes backtick-delimited code, so English prose with possessive apostrophes (e.g. `branch's … base's`) is never matched as a quoted path
  - File existence is validated on click (not during detection) to keep terminal and document scanning fast
  - Works alongside existing RangeLink `#L` navigation — no conflicts
- **Forgiving filename navigation** - Links with bare filenames (no directory path) now navigate when exactly one matching file exists in the workspace (#342)
  - Covers links generated by AI tools that omit directory prefixes (e.g., `RangeLinkNavigationHandler.ts#L10`)
  - When the filename is ambiguous (multiple matches) or not found, the existing "Cannot find file" warning is shown
- **Status bar bound-state appearance** - The R-M status bar icon now dynamically reflects bind state (#23)
  - Tooltip shows the bound destination name (e.g., `RangeLink — Terminal ("bash")`) when bound, or `RangeLink — no destination bound` when unbound
  - Uses prominent theme color (`statusBarItem.prominentForeground`) when bound, resets to default when unbound

<!-- TODO: #366 unhide when bookmarks graduate from beta — re-add these entries to the sections above
- R-M menu: add "List Bookmarks / Manage Bookmarks" bullet
- Editor Content context menu: add "RangeLink: Save Selection as Bookmark" row
- **Bookmarks System** - Save code locations for quick access later
  - **Save Selection as Bookmark (R-B-S)** - `Cmd+R Cmd+B Cmd+S` (Mac) / `Ctrl+R Ctrl+B Ctrl+S` (Win/Linux)
    - Save current selection as a reusable bookmark with custom label
    - Also available via Command Palette and editor context menu (right-click)
  - **List Bookmarks (R-B-L)** - `Cmd+R Cmd+B Cmd+L` (Mac) / `Ctrl+R Ctrl+B Ctrl+L` (Win/Linux) - Select a bookmark to paste its link to bound destination (or clipboard if unbound) - Manage bookmarks via the gear icon action in the bookmark list
    -->

### Changed

- **Links with unsafe paths auto-quoted** - RangeLinks containing spaces, parentheses, or other shell-unsafe characters are automatically single-quoted at generation time, enabling round-trip navigation. Both single-quoted (`'My Folder/file.ts#L10'`) and double-quoted (`"My Folder/file.ts#L10"`) formats are detected by the clickable link scanner in terminal and document providers. Clipboard always receives the raw unquoted link. Quoting is handled in the core library so all consumers benefit automatically. (#320)
- **Text editor destination no longer requires split editor** - Bind to any text editor regardless of tab group layout (#279)
  - **Before:** Required 2+ tab groups (split editor) to bind a text editor destination
  - **After:** Bind any text editor; if you try to paste to the same file you're selecting from, RangeLink copies to clipboard and shows a helpful message
  - Self-paste detection prevents the "paste into yourself" problem without restricting valid workflows
  - **Tip:** When self-paste is detected for R-L, the message suggests R-C (clipboard-only) as an alternative
- **Editor context menu labels** - Selection items now have "RangeLink:" prefix (#243)
  - **Before:** "Copy Range Link [⌘R ⌘L]" (command palette title with keybinding in title)
  - **After:** "RangeLink: Send RangeLink" (consistent prefix, cleaner appearance)
- **Improved error message for stale selections** - Better guidance when external file changes cause selection loss (#258)
  - **Before:** "No text selected. Select text and try again."
  - **After:** "No text selected. Click in the file, select text, and try again."
  - Addresses VSCode behavior where `editor.selections` returns stale data after external modifications
- **Paste Selected Text UX** - Quick pick when no destination bound (#90)
  - **Before:** Silently copied to clipboard with no indication
  - **After:** Select destination → binds and pastes in one action
  - Dismisses silently when user presses Escape (no clipboard fallback — user can retry)
  - Edge case: Shows info notification if no destinations exist
- **Send RangeLink and Send Portable Link show picker when unbound** — These commands now open the destination picker when no destination is bound, consistent with Send Selected Text and Send File Path (#373)
  - **Before:** Fell back silently to clipboard when unbound
  - **After:** Opens destination picker; binds and sends in one action; dismisses silently on Escape
  - Use Copy RangeLink or Copy RangeLink (Absolute) for clipboard-only behavior
- **Untitled file navigation works in all locales** - Clicking a RangeLink that references an open untitled file now navigates correctly regardless of VS Code's display language (#101)
  - **Before:** Only English "Untitled-N" names were recognized; non-English locales (e.g., French "Sans titre-1") showed "Cannot find file"
  - **After:** The fallback searches all open untitled documents by URI scheme, which is locale-independent
  - Case-insensitive matching ensures links work even when casing differs between the link and the document name
- **Jump to Bound Destination UX** - Quick pick when no destination bound (#173)
  - **Before:** Error message "No destination bound. Bind a destination first."
  - **After:** Select destination → binds and jumps in one action
  - Dismisses silently when user presses Escape
  - Edge case: Shows info notification if no destinations exist (e.g., no terminal, no AI extensions)
- **Two-verb command vocabulary** — Commands now use **Send** (deliver to destination, picker if unbound) or **Copy** (clipboard only) instead of the previous mix of "Copy" and "Paste" verbs (#373)
  - "Copy Range Link" → **Send RangeLink** (now delivers to destination; see picker-when-unbound behavior below)
  - "Copy Range Link (Absolute)" → **Send RangeLink (Absolute)**
  - "Copy Portable Link" → **Send Portable Link**
  - "Copy Portable Link (Absolute)" → **Send Portable Link (Absolute)**
  - "Copy Range Link (Clipboard Only)" → **Copy RangeLink** (always clipboard; verb is now unambiguous)
  - "Copy Range Link (Clipboard Only, Absolute)" → **Copy RangeLink (Absolute)**
  - "Paste Selected Text to Bound Destination" → **Send Selected Text**
  - "Paste Current File Path" → **Send Current File Path**; "Paste Current File Path (Absolute)" → **Send Current File Path (Absolute)**
  - "Paste File Path" → **Send File Path**; "Paste File Path (Absolute)" → **Send File Path (Absolute)**
  - Context menu entries updated to match (e.g., "RangeLink: Paste Selected Text" → "RangeLink: Send Selected Text")
- **Vocabulary alignment: "Paste Destination" → "Destination"** - Docs now use "destination" and "bind/bound" consistently (#339)
  - The "Paste" prefix was coined in v0.3.0 when destinations only pasted links — the feature now supports bind, unbind, jump, focus, and pick
  - Section headers, body text, and context menu descriptions updated across README and CHANGELOG
- **Cleaner command titles** - Removed redundant "RangeLink" from command palette titles (#243)
  - **Before:** "RangeLink: Bind RangeLink to Terminal Destination"
  - **After:** "RangeLink: Bind to Terminal"
  - Category "RangeLink" already provides the namespace; titles now focus on the action
- **Unbind hidden when nothing bound** - "RangeLink: Unbind" now hides from the command palette when no destination is bound (via `when: rangelink.isBound`) instead of showing grayed out (#571)
  - **Before:** Unbind always appeared in the command palette, grayed out when unbound
  - **After:** Unbind only appears when a destination is bound, matching the existing menu and keybinding behavior
- **Consistent status bar prefix** - Every status bar message now carries `RangeLink: ` (or `✓ RangeLink: ` for success confirmations) so the source is always identifiable in the shared IDE status bar (#549)
  - Toast messages (info/warning/error) no longer carry `RangeLink: ` since VS Code already shows the extension source in the toast popup

### Fixed

- **Full-line navigation selection** - Fixed `#L10` selecting only first character instead of entire line. Full-line links (`#L10`, `#L10-L15`) now correctly select from start of first line to end of last line.
- **Full-line link generation with newline** - Fixed link generation when selection includes trailing newline. Selecting "line 20 + newline" now correctly generates `#L20` instead of `#L20-L21`.
- **Wrapped link navigation** - Fixed navigation failing when RangeLinks are wrapped in backticks, quotes, or angle brackets. Wrapper characters (`` ` ``, `'`, `"`, `<`, `>`) were captured as part of the path, producing unresolvable paths like `` `file.ts ``. The link detection pattern now excludes these characters from path matching. (#310)
- **Clickable File Paths ignored custom delimiter config** - Fixed the file path terminal and document providers hardcoding the default `#L` delimiter for the RangeLink coexistence guard. With custom delimiters (e.g. `@l`), paths like `./src/file.ts@l10` were incorrectly matched as plain file paths instead of deferring to RangeLink. Both providers now use the runtime delimiter config. (#253)
- **Markdown link navigation** - Fixed navigation failing when a RangeLink appears as the URL inside Markdown link syntax, e.g. ``[`file.ts:876`](src/file.ts#L876)``. The `](` boundary was captured as part of the path, producing unresolvable paths like `](src/file.ts`. (`#379`)
- **Web URLs no longer hijacked as RangeLinks** - Fixed clickable links incorrectly capturing URLs like `https://example.com/path/file.ts#L10`, which caused "file not found" errors when clicked. HTTP, HTTPS, and FTP URLs are now properly ignored while local file paths continue to work. (#288)
- **Stale viewColumn after split/move** - Fixed paste targeting the wrong tab group when a bound text editor is moved between tab groups after binding. The editor's viewColumn is now resolved dynamically at paste time instead of using the stale bind-time snapshot. Shows clear error messages when the bound editor is no longer visible or is open in multiple tab groups. (#307)
- **Text editor paste to hidden tabs** - Bound text editor no longer needs to be the topmost tab in its pane. Paste now works even when the bound file is hidden behind other tabs—RangeLink automatically brings it to the foreground during paste. (#181)
- **Document link tooltip shows raw JSON** - Fixed hover tooltip displaying raw markdown with command URIs and JSON payloads instead of clean human-readable text. Defers the command URI target to `resolveDocumentLink()` so the hover shows only the tooltip string (e.g., "Open path/to/file.ts:10-20 • RangeLink"). (#311)
- **Full-line selection validation error** - Fixed `SELECTION_ZERO_WIDTH` error when using Ctrl+L or triple-click to select full lines. The selection normalization now correctly sets the end character to the line length instead of 0. (#306)
- **Text editor binding validation** - Prevents binding to read-only editors (git diff views, output panels, settings UI) that would cause paste operations to fail with confusing errors. Now shows clear error messages: "Cannot bind to read-only editor (git)" or "Cannot bind to file.png - binary file".
- **Smart padding preserves whitespace-only text** - Fixed `applySmartPadding()` incorrectly trimming whitespace-only strings to empty. Now whitespace-only content is preserved when using destinations.
- **Re-binding same AI assistant no longer shows redundant confirmation** - Binding to an AI assistant you're already bound to now shows "already bound" instead of a "Replace?" dialog. (#396)
- **Guard against paste to wrong tab group** — RangeLink now detects when the bound file is open in multiple editor groups and shows a clear error instead of pasting to the wrong instance. A proactive warning also appears immediately when the conflict is detected so you know before attempting to paste. (https://github.com/couimet/rangeLink/issues/315)
- **Whitespace-only content no longer silently dropped** - Selecting whitespace (spaces, tabs, newlines) from terminal output or code indentation now reaches the bound destination. Previously the eligibility check rejected it, showing "copied to clipboard" while nothing arrived. (#362)
- **Unbind active when no destination bound** — The Unbind command (`R-U`) and its context menu entries were active even with no destination bound. Unlike send/paste commands that show a destination picker when unbound, unbind has no useful unbound flow — binding just to immediately unbind is pointless. Now disabled via `rangelink.isBound` context key. (#114)
- **Binding survives language-mode changes** — Changing a bound file's language mode (manually or via auto-detection) no longer silently breaks the binding. Previously the binding was lost with no notification, requiring a re-bind. (#472)

<!-- markdownlint-enable MD038 -->

## [1.0.0]

### Added

- **Fully automatic paste for Claude Code and Cursor AI** - Zero-friction workflow completes the v0.3.0 vision
  - v0.3.0 required manual `Cmd+V` paste after link was copied — that friction is gone
  - Now uses clipboard + programmatic paste technique for seamless auto-insertion
  - All AI chat destinations now provide identical UX: select code → link appears → keep typing
  - "One Keybinding to Rule Them All" — now it truly does
  - Switch AI assistants without relearning shortcuts — same R-keybindings, any AI
- **GitHub Copilot Chat Integration** - Paste destination for GitHub Copilot Chat
  - Automatically inserts links and selected text directly into GitHub Copilot Chat
  - Command: "Bind RangeLink to GitHub Copilot Chat Destination"
  - Requires GitHub Copilot Chat extension
  - Consistent with RangeLink's unified paste destination workflow (auto-focus, cursor positioning)
- **Smart bind with confirmation** - Quick switching between paste destinations
  - Run any "Bind to..." command when already bound to automatically replace with confirmation
  - QuickPick dialog shows current and new destination before replacing
  - No need to manually unbind first - flow handles unbind → bind seamlessly
  - Prevents accidental binding to same destination (shows info message instead)
  - Toast notifications show replacement info: "Unbound X, now bound to Y"
  - Integrated with all bind commands (Claude Code, Cursor AI, GitHub Copilot Chat, Terminal, Text Editor)
- **Paste Selected Text to Destination (R-V) 🚐** - Send selected text directly to bound destinations, not just links
  - New command: "Paste Selected Text to Bound Destination" (`Cmd+R Cmd+V` / `Ctrl+R Ctrl+V`)
  - Works with all destination types: Claude Code Extension, Cursor AI, GitHub Copilot Chat, Terminal, Text Editor
  - Supports single and multi-selection (concatenates with newlines)
  - Clipboard fallback when no destination bound
  - Perfect for quickly sharing code snippets with AI assistants
  - Consistent with existing paste destination workflow (auto-focus, cursor positioning)
  - **Why 🚐 (RV emoji)?** Keybinding preserves `R` prefix (like RangeLink's `R+L`), and `V` mirrors the standard paste gesture (`Cmd+V`). The RV/camper emoji is a playful reminder of this mnemonic.
- **Jump to Bound Destination (R-J)** - Quickly focus your currently bound destination
  - New command: "Jump to Bound Destination" (`Cmd+R Cmd+J` / `Ctrl+R Ctrl+J`)
  - Instantly brings focus to terminal, text editor, or AI chat destination
  - No more hunting for bound destinations buried under tabs or panes
- **RangeLink Clipboard-Only Mode (R-C)** - Generate RangeLinks directly to clipboard, bypassing paste destinations
  - New commands: "Copy Range Link (Clipboard Only)" (`Cmd+R Cmd+C` / `Ctrl+R Ctrl+C`)
  - Generates formatted RangeLinks (e.g., `src/auth.ts#L42C10-L58C25`) with relative or absolute paths
  - Useful for sharing absolute-path links across projects or IDE instances without requiring to unbind a destination first.
  - Gives explicit control over when links paste to bound destinations vs clipboard only
- **i18n foundation** - Message code system for future localization support. English only currently.

### Changed

- **Less intrusive auto-unbind notifications** - When a bound text editor document closes, the auto-unbind notification now appears in the status bar (2 seconds) instead of as a popup dialog. This makes the background cleanup less disruptive to your workflow.

### Fixed

- **Single-position navigation** - Fixed regression introduced in v0.3.0 where navigating to single-position links (e.g., `file.ts#L32C1`) showed invisible cursors instead of visible 1-character selections.

## [0.3.0]

### Added

- **Paste Destinations System** - Universal paste destination framework for auto-sending links
  - Unified architecture supports AI chat integrations, terminal and text editor
  - One destination active at a time (Claude Code OR Cursor AI OR terminal OR text editor)
  - Seamless workflow: select code → link appears where you need it
- **Claude Code Extension Integration** - Streamlined clipboard workflow for Anthropic's official Claude extension
  - Automatically copies link and opens Claude Code chat panel
  - Works in both VSCode and Cursor IDE
  - One-paste workflow: user pastes with Cmd/Ctrl+V (workaround for API limitation)
  - Command: "Bind RangeLink to Claude Code Destination"
- **Cursor AI Integration** - Streamlined clipboard workflow for Cursor IDE
  - Automatically copies link and opens Cursor chat panel
  - One-paste workflow: user pastes with Cmd/Ctrl+V (workaround for API limitation)
  - Command always discoverable in Command Palette for both VSCode and Cursor
  - Shows helpful message in VSCode directing users to Cursor IDE
  - Command: "Bind RangeLink to Cursor AI"
- **Text Editor Destination** - Paste generated links directly into any text-based editor
  - Works with untitled/scratch files, markdown, code files, any text document
  - Perfect for drafting AI prompts before sending to AI assistants
  - Bind any text editor as paste destination (Command Palette → "Bind RangeLink to Text Editor Destination")
  - Requires split editor (2+ tab groups) and bound file must be topmost tab for auto-paste
  - Auto-paste links at cursor position with smart padding
  - Auto-focuses bound editor after paste (RangeLink's unified UX pattern across all destinations)
  - Clipboard fallback with reminder when bound file hidden behind other tabs
  - Blocks binary files (images, PDFs, archives) - only text-like files
  - Auto-unbinds when editor closes with notification
  - See README for full workflow details
- **Editor Link Navigation** - Click RangeLinks in any editor file to navigate
  - Primary use case: Validate links in scratchpad files before sending to claude-code
  - Works in all file types: markdown, text, code, untitled files
  - Hover tooltips show full navigation details
  - Supports all link formats: single-line, ranges, columns, rectangular mode
  - Reuses terminal navigation logic for consistency

### Changed

- **Unified Paste Destination Management** - Single manager replaces separate terminal/chat systems
  - Command renamed: `rangelink.unbindTerminal` → `rangelink.unbindDestination`
  - Simplified bind/unbind commands work consistently across all destination types
  - Improved error handling and user feedback
- **Terminology Updates** - Harmonized vocabulary across extension
  - "Terminal Binding" → "Terminal Paste Destination"
  - Consistent "Paste Destinations" terminology in UI and docs

## [0.2.1]

### Fixed

- **Critical packaging bug** - Fixed "Cannot find module" errors in v0.2.0
  - Separated `dist/` (production bundle) from `out/` (development output)
  - Follows official VSCode extension conventions
  - Prevents TypeScript compiler from overwriting esbuild's production bundle
  - Eliminates root cause of runtime module loading failures

## [0.2.0]

### Added

- **Terminal Link Navigation** - The killer feature for AI-assisted workflows
  - Click RangeLinks in your terminal to jump directly to code
  - **Cmd+Click** (Mac) or **Ctrl+Click** (Windows/Linux) to navigate
  - Instant file opening with precise cursor positioning
  - Works with single-line, and multi-line ranges
  - Smart path resolution for workspace-relative and absolute paths
  - Helpful tooltips showing the exact location that will be opened
  - Parse validation prevents navigation on invalid links
- **Terminal Binding** - Auto-send generated links to integrated terminal
  - Zero copy/paste friction for AI-assisted development
  - Links appear instantly where claude-code and other tools can see them
- Link validation with informative tooltips displaying full range context

### Changed

- **Broader VSCode compatibility** - Minimum version lowered from 1.80.0 to 1.49.0
  - Now supports 31 additional VSCode versions (3 years of releases)
  - Benefits users on stable corporate environments and older machines
  - Based on `registerTerminalLinkProvider` API availability (introduced in v1.49.0)
- Centralized asset management with build-time sync from monorepo `/assets/` directory
- `README` significantly streamlined: combined redundant sections, added compelling opening quote, removed overpromising claims
- Tool mentions now lead with claude-code (origin story) before other editors
- Refactored internal architecture with `RangeLinkService` for better maintainability

### Fixed

- Extension `README` now uses GitHub raw URL for logo (displays correctly in installed extensions, marketplace, and GitHub)
- Fixed ESLint configuration for better monorepo build reliability
- Fixed marketplace version badge URL in `README` (was using wrong publisher/extension name)
- Build process now explicitly deletes target files to prevent stale artifacts
- `CHANGELOG` now focuses only on extension changes (removed monorepo/internal documentation items)

## [0.1.0]

### Added

- Initial release to VS Code Marketplace
- Link generation with relative and absolute paths
- GitHub-style notation support (`#L10-L25` format)
- Rectangular selection support with `##` notation
- BYOD (Bring Your Own Delimiters) portable links for cross-configuration compatibility
- Custom delimiter configuration with comprehensive validation
- Reserved character validation preventing parsing ambiguities
- Delimiter conflict detection (substring and uniqueness checks)
- Comprehensive error handling with fallback to defaults
- Structured logging with stable error codes for i18n readiness
- Status bar feedback for link creation
- Command palette integration with four main commands:
  - Copy Range Link (relative path)
  - Copy Range Link (absolute path)
  - Copy Portable Link (relative path)
  - Copy Portable Link (absolute path)
- Context menu integration for all commands
- Keyboard shortcuts:
  - `Cmd+R Cmd+L` / `Ctrl+R Ctrl+L` - Copy Range Link
  - `Cmd+R Cmd+Shift+L` / `Ctrl+R Ctrl+Shift+L` - Copy Range Link (Absolute)
  - `Cmd+R Cmd+P` / `Ctrl+R Ctrl+P` - Copy Portable Link
  - `Cmd+R Cmd+Shift+P` / `Ctrl+R Ctrl+Shift+P` - Copy Portable Link (Absolute)

[Unreleased]: https://github.com/couimet/rangelink/compare/vscode-extension-v2.0.0...HEAD
[2.0.0]: https://github.com/couimet/rangelink/compare/vscode-extension-v1.0.0...vscode-extension-v2.0.0
[1.0.0]: https://github.com/couimet/rangelink/compare/vscode-extension-v0.3.0...vscode-extension-v1.0.0
[0.3.0]: https://github.com/couimet/rangelink/compare/vscode-extension-v0.2.1...vscode-extension-v0.3.0
[0.2.1]: https://github.com/couimet/rangelink/compare/vscode-extension-v0.2.0...vscode-extension-v0.2.1
[0.2.0]: https://github.com/couimet/rangelink/compare/vscode-extension-v0.1.0...vscode-extension-v0.2.0
[0.1.0]: https://github.com/couimet/rangelink/releases/tag/vscode-extension-v0.1.0
