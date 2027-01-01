# Master prompt bar, for Foyer

[Foyer](https://github.com/git-pi-e/t3-foyer) is a custom frontend for the [T3 Code](https://t3.codes) desktop app. This adds one line on top of its message box, on Home, in every thread and in side chats:

![The bar above the message box](master-prompt-bar.png)

- **Rings** for how full the context is, and how much of your 5-hour and 7-day limits is used. They turn yellow at 75% and red at 90%. Point at one for the details and the time it resets.
- **Prompt cache**: `warm` with the minutes that are left, or `cold`.
- **Master prompt** rewrites your draft into a stronger, more ambitious prompt and puts it in the box for you to read before you send it. **Undo** brings your own words back.
- **Compact** has the agent sum up the chat, like `/compact`.

The bar only shows what T3 Code knows already. A model is asked for something only when you press **Master prompt** or **Compact**.

## Install on Windows

1. Send or save any unsent text in T3 Code, because its window reloads.
2. In PowerShell, run:

   ```powershell
   irm https://github.com/PicPoketer/fluffy-octo-enigma/raw/HEAD/foyer/install.ps1 | iex
   ```

If T3 Code shows Foyer already, that is all. Your looks, categories and settings stay. Otherwise the installer prints the three clicks that are left.

- **Turn the bar off**: **Customize Foyer**, then **Master prompt bar**.
- **Go back to the Foyer you had**: `t3-foyer rollback` in a new terminal. Foyer's own installer brings its newest version back.

## When T3 Code updates

Each T3 Code version needs a build of its own. Where one is missing, the installer says so and changes nothing. To make it, open [Foyer builds](https://github.com/PicPoketer/fluffy-octo-enigma/actions/workflows/foyer.yml) and press **Run workflow**. Then run `t3-foyer update`.

To have that done every hour, add a repository variable called `BUILDS` with the value `on`. On the computer, `t3-foyer auto-update on` then gets each new build by itself.

## How Master prompt works

Claude Opus 5.6 writes the rewrite on your own Claude account, whatever model the chat runs on. Without that model, the one you have picked does it, and a message says so. Each press counts toward your limits.

- It reads your draft, the latest part of the chat and, where that helps, a few of the project's files. Every request for permission is turned down, so it changes nothing.
- It works in a side chat called Master prompt that is deleted when it is done. A chat that has no first message yet cannot have one, so then a thread with that name shows in the list for a moment. Without a project, T3 Code also keeps an empty folder for it in `.t3\scratch`, as it does for every chat without a project.
- Press the button again to stop it. If you change your message in the meantime, your text stays and **Use rewrite** swaps the two.
- Links, `@files` and terminal excerpts from your draft are put back if the rewrite drops them. Slash commands are left alone.

## What is in this folder

| File | What it is |
| --- | --- |
| `master-prompt-bar.patch` | The whole change to Foyer, with its tests |
| `build.sh` | Gets Foyer, adds the patch and builds it for one T3 Code version, on a Mac or on Linux |
| `install.ps1` | Foyer's installer for Windows, set to get its builds from this repository |
| `LICENSE` | Foyer's license (MIT) |

Unofficial, and not affiliated with Foyer or T3 Tools, Inc.
