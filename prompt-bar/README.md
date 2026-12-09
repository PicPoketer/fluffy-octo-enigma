# prompt-bar

One bar above the Claude Code prompt box:

```
◔ 9% context   ○ 5% 5h   ◑ 42% 7d   ● warm 53m cache   [ ✦ Master prompt ]   [ Compact ]
```

- **Rings** for how full the context window is and how much of the 5-hour and 7-day usage limits you've used. They turn yellow at 75% and red at 90%. Desktop and VS Code draw real rings; the terminal draws ring glyphs (○ ◔ ◑ ◕ ●).
- **Prompt cache**: `warm 53m` with the minutes left before it expires, or `cold`. The expiry time is the one Claude Code reports: an hour after the last request where the session uses the 1-hour cache, five minutes where it uses the 5-minute one.
- **✦ Master prompt** rewrites the draft in your prompt box into a stronger, more ambitious prompt and puts it back in the box, so you read it before you send it. **↶ Undo** puts your draft back. When the cache is warm, the rewrite reads the conversation, so it knows your project. When the cache is cold, it rewrites the draft on its own, so you don't pay to cache the whole conversation again.
- **Compact** runs `/compact`.

The bar reads Claude Code's own numbers and makes no model calls. Only a press of Master prompt calls the model; Compact compacts as `/compact` does.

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

It needs a recent Claude Code; it was built and tested on 2.1.340.

## Use

- **Desktop / VS Code**: click the buttons.
- **Terminal**: click a button (fullscreen layout), or press `ctrl+x` then `tab` to focus the bar, then `m` for Master prompt or `u` for Undo, or Tab to a button and press Enter. `ctrl+x ctrl+a` collapses the bar.

The 5h and 7d rings show `–%` when Claude Code has no reading for them: before the first reply, or when you use an API key rather than a subscription, since the limits come from a subscription.

## Files

- `hooks/register.tsx`: the mod
- `types/index.d.ts`: the values it keeps for the session
- `tests/bar.test.tsx`: run with `claude plugin test prompt-bar`
