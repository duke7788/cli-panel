# cli-panel

**English** | [繁體中文](README.zh-TW.md)

A Claude Code mod that shows a usage status bar with ring gauges for Codex (GPT) and Antigravity (agy) above the input box. Its side panel shows each tool's work status and usage, and lets you switch the model and reasoning effort for both, as well as Antigravity's Orchestrator decision / execution models.

> Designed mainly for the Claude desktop app. It also works in Claude Code in a terminal, with a simpler look (see Features).
>
> The interface is available in English and Traditional Chinese. The screenshots below show the Chinese interface; the captions explain what each part means.

## Screenshots

The status bar above the input box (ring gauges show remaining usage for each tool):

![Status bar](docs/images/status-bar.jpg)

The side panel, with one card per tool. Each card has four sections: status (狀態), usage (額度), recent tasks (近期任務) and settings (設定):

<p>
  <img src="docs/images/side-panel-codex.jpg" alt="Codex card" width="49%">
  <img src="docs/images/side-panel-agy.jpg" alt="Antigravity card" width="49%">
</p>

The task log (任務紀錄) opened by clicking a recent task:

![Task log](docs/images/task-log.jpg)

## Features

- Shows only what is installed: Codex appears when `~/.codex` exists, and Antigravity appears when `%LOCALAPPDATA%\agy\bin\agy.exe` exists.
- Each tool has an enable switch (Enabled) in the side panel. A disabled tool is not checked: no files are read and no programs are run. The setting is kept for later conversations.
- Type `/cli-panel` to bring up the status bar. It also appears automatically when Claude runs `codex exec` or `agy -p`.
- While a tool is working, the elapsed minutes:seconds are shown. This is read from each tool's log files, so runs in the background, in a terminal or in other conversations are visible too. Subagents spawned by Codex are not timed separately; timing always counts from the start of the main task. If a Codex task is stopped midway and its log never records an end, it is shown as stopped as soon as no `codex.exe` process is found (within about 5 seconds), instead of waiting 30 minutes.
- Not signed in is shown clearly: that tool's part of the status bar turns into a red "not signed in" with the sign-in command, and the side panel card shows how to sign in under its title. This is checked at the same times as usage (when the status bar opens, when ↻ is pressed, when a task ends): for Codex, whether the usage query asks for a sign-in; for Antigravity, `agy login --status` is run when usage cannot be read. When a `codex exec` or `agy -p` run by Claude stops because it is not signed in, a toast also appears. After signing in, press ↻ to clear it.
- In the side panel, each tool's card is split into four sections in order: status, usage, recent tasks and settings. Recent tasks lists the latest 3: the first line of the prompt, the start time and the duration (or "working").
- A running task in recent tasks has a spinner in front of it and an extra line of rough progress: for Codex, its latest progress message; for Antigravity, how many times it has responded.
- Clicking a recent task opens the task log (任務紀錄) panel. For Codex it lists the full prompt, every progress message, the files it edited directly (files written by shell commands are not counted) and how many commands it ran. Antigravity's conversation format is not public, so only basic details and the `agy -r` command for resuming the conversation are shown.
- Usage and model lists are not polled on a timer: they are queried once when the status bar opens, and usage is queried again when a task ends. While Codex is working, the latest usage it writes to its conversation log each turn is also read (agy does not store usage locally, so it is not updated while working). Once a usage reset time has passed, the display shows the usage as restored. Press ↻ to refresh if the numbers look out of date.
- The top left of the side panel shows cli-panel's own version. When a newer version is on GitHub, an "Update to x.y.z" (更新到 x.y.z) button appears. It uses the current Claude to run `claude plugin marketplace update local-mods` and `claude plugin update cli-panel@local-mods` (running `git pull --ff-only` first if the plugin folder is a git folder). Afterwards, run `/reload-plugins` or start a new conversation to apply it.
- Each card shows the tool's version. When a newer Codex is available, an "Update to x.y.z" button appears and updates it with `npm install -g @openai/codex@latest` (unavailable while Codex is working). Antigravity updates itself in the background, so only its version is shown. The latest versions are checked on npm when the status bar opens or ↻ is pressed.
- Checking usage and status only reads files and never writes them. Only switching the model or reasoning effort in the side panel writes to `~/.codex/config.toml` or `~/.gemini/antigravity-cli/settings.json`, and the previous version is first backed up as a `.bak-cli-panel` file in the same folder.
- Windows only for now: Antigravity detection and Codex usage queries depend on Windows paths and PowerShell.
- Interface language: English or Traditional Chinese. On first use it follows the Windows display language (Chinese when it is Chinese, English otherwise or when it cannot be read). The Language menu in the "cli-panel settings" card at the bottom of the side panel switches it, and the choice is kept for later conversations.
- Designed mainly for the desktop app. It also works in the terminal: the terminal cannot draw images, so the rings become usage text and the status bar buttons read Refresh / Settings / Close.

## Installation

In Claude Code in a terminal, enter:

```
/plugin install cli-panel --marketplace duke7788/cli-panel
```

When asked `Add marketplace?`, type `y`, choose an install scope (the first one is user scope), and press Enter.

From the command line:

```
claude plugin install cli-panel --marketplace duke7788/cli-panel
```

In the Claude desktop app (where `/plugin` is not available): click the + next to the input box, choose Plugins, add `duke7788/cli-panel` with Add marketplace, then click Add plugin.

## Optional: suggested rules for CLAUDE.md

The cli-panel status bar appears automatically when Claude runs `codex exec` or `agy -p`. However, Claude does not hand tasks to Codex or Antigravity on its own by default. Add the rules below to `~/.claude/CLAUDE.md` (for all projects) or to a project's `CLAUDE.md` so Claude knows when and how to hand tasks over. You can add only the sections you need.

```markdown
### Handing tasks to Codex / GPT

* **Trigger**: When the user asks to hand a task to GPT or Codex, run it through the Codex CLI (`codex exec`).
* **How to run**: Add `--skip-git-repo-check` outside a git folder. When files need to be written (images, for example), explicitly add `--sandbox workspace-write`; otherwise the default is read-only, Codex's writes are refused and it keeps retrying. If the current shell cannot find `codex`, reload PATH first.
* **Model settings**: Keep the default model, reasoning effort and speed tier from `~/.codex/config.toml`; do not add flags that lower them.

### Handing tasks to Gemini / agy

* **Trigger**: When the user asks to hand a task to Gemini or agy, run it through Antigravity CLI headless mode (`agy -p "<prompt>"`).
* **How to run**: On Windows, `agy` is installed in `%LOCALAPPDATA%\agy\bin`; if the current shell cannot find `agy`, reload PATH first. Give agy the complete task, let it finish with its own tools, then read back the result. Tasks often take longer than 2 minutes, so set a long command timeout (for example 5 minutes) and add `--print-timeout 300s` to avoid hanging.
* **Terms of service**: Follow the Antigravity terms of service. Do not take or reuse agy's login credentials, do not modify or bypass agy, and do not turn off its tools to call it turn by turn as a bare model; do not add `--dangerously-skip-permissions`.
* **Model settings**: Keep agy's default model and reasoning effort; do not add `--model` or `--effort` flags that lower them.

### Image generation (optional, adjust to taste)

* **Division of work**: When the user asks for an image, hand it to Codex by default; hand it to agy when the user names agy or Gemini, and to Codex when the user names Codex or GPT.
* **Output location**: Specify an output path inside the current working folder in the prompt.
* **Write permission**: Codex needs `--sandbox workspace-write`; agy needs no extra permission flags.
```

cli-panel itself does not need to be mentioned in CLAUDE.md: once installed, the status bar appears automatically whenever Claude runs `codex exec` or `agy -p`, with no extra action from Claude.
