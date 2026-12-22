# prompt-bar

One bar above the Claude Code prompt box:

```
◔ 9% context   ○ 5% 5h   ◑ 42% 7d   ● warm 53m cache   [ ✦ Master prompt ]   [ Compact ]
```

- **Rings** for how full the context window is and how much of the 5-hour and 7-day usage limits you've used. They turn yellow at 75% and red at 90%. Desktop and VS Code draw real rings; the terminal draws ring glyphs (○ ◔ ◑ ◕ ●).
- **Prompt cache**: `warm 53m` with the minutes left before it expires, or `cold`. The expiry time is the one Claude Code reports: an hour after the last request where the session uses the 1-hour cache, five minutes where it uses the 5-minute one.
- **✦ Master prompt** rewrites the draft in your prompt box into a stronger, more ambitious prompt and puts it back in the box, so you read it before you send it. **↶ Undo** puts your draft back. See [How Master prompt works](#how-master-prompt-works).
- **Compact** runs `/compact`.

The bar reads Claude Code's own numbers and makes no model calls. Only a press of Master prompt calls the model; Compact compacts as `/compact` does.

## How Master prompt works

Opus 5.6 writes every rewrite, whatever model your session runs on. If your account can't use it, the session's own model does the rewrite and a toast says so.

Before it writes, it reads:

- **the conversation**, so "yes, the first one" becomes a sentence that says what you are approving
- **the project**: `CLAUDE.md`, the package file, git branch, changes and recent commits, the file list, any file you mention with `@`, and the few files that best match the words in your draft

It sizes the rewrite to the ask: an approval stays a sentence or two, a question stays a question, and a feature gets the goal, the constraints and a way to check it's done. If a rewrite drops an image, an `@file` or a link from your draft, the bar adds it back. Slash commands are left alone.

When your session runs on Opus 5.6 and the cache is warm, it reads the whole conversation from the cache. Otherwise it sends the recent messages only, so you don't pay to cache the whole conversation again. A rewrite took about 3 to 12 seconds in testing.

What it reads goes to the model, as when Claude reads a file. Keys and tokens it recognizes are masked first, and it never opens `.env` or key files.

## Install

In a terminal session, at the prompt:

```
/plugin install prompt-bar --marketplace PicPoketer/fluffy-octo-enigma
```

Answer `y` to add the marketplace, then pick the scope (user is first). Or from a shell:

```
claude plugin install prompt-bar --marketplace PicPoketer/fluffy-octo-enigma
```

In the Desktop app, where `/plugin` doesn't run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `PicPoketer/fluffy-octo-enigma`, then **Add plugin**. A plugin installed from the terminal at the user scope also loads in the Desktop app's Code tab.

It needs a recent Claude Code; it was built and tested on 2.1.354.

To update later, run `claude plugin marketplace update picpoketer-mods`, then `claude plugin update prompt-bar@picpoketer-mods`, and restart Claude Code.

## Use

- **Desktop / VS Code**: click the buttons.
- **Terminal**: click a button (fullscreen layout), or press `ctrl+x` then `tab` to focus the bar, then `m` for Master prompt or `u` for Undo, or Tab to a button and press Enter. `ctrl+x ctrl+a` collapses the bar.

The 5h and 7d rings show `–%` when Claude Code has no reading for them: before the first reply, or when you use an API key rather than a subscription, since the limits come from a subscription.

## Files

- `hooks/register.tsx`: the bar and its buttons
- `hooks/prompt.ts`: what Master prompt tells the model
- `hooks/context.ts`: what it reads first
- `types/index.d.ts`: the values it keeps for the session
- `tests/bar.test.tsx`: run with `claude plugin test prompt-bar`
