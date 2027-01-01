# fluffy-octo-enigma

A bar for the prompt box, with usage rings, the prompt cache and a Master prompt button. There is one for the T3 Code desktop app and one for Claude Code.

## foyer

The bar inside [Foyer](https://github.com/git-pi-e/t3-foyer), for the T3 Code desktop app. In PowerShell on Windows:

```powershell
irm https://github.com/PicPoketer/fluffy-octo-enigma/raw/HEAD/foyer/install.ps1 | iex
```

What it does, how to go back and what to do when T3 Code updates: [foyer/README.md](foyer/README.md).

## prompt-bar

A Claude Code mod.

One bar above the prompt box: rings for how full the context window is and how much of the 5-hour and 7-day usage limits are used, the prompt cache (`warm 53m` or `cold`), and a **✦ Master prompt** button that rewrites your draft into a stronger prompt and puts it back in the box for you to read before sending.

Install, at the prompt of a terminal session:

```
/plugin install prompt-bar --marketplace PicPoketer/fluffy-octo-enigma
```

Details and usage: [prompt-bar/README.md](prompt-bar/README.md).
