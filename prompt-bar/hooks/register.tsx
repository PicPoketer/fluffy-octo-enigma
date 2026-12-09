import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  ModelCompleteResult,
  Register,
  RenderSurface,
  SessionUsage,
  ThemeKey,
} from 'claude-code'

import type { BarSnapshot } from '../types'

// What the bar draws from. `snapshot` is Claude Code's own usage reading,
// refreshed when the engine measures and on a timer; nothing here calls the
// model except a press of Master prompt.
const snapshot = atom(
  { plugin: 'prompt-bar', key: 'snapshot' } as const,
  null,
  { shape: 'snapshot-1' },
)
const isRewriting = atom(
  { plugin: 'prompt-bar', key: 'isRewriting' } as const,
  false,
)
// The draft as it was before the last rewrite, for Undo; cleared on submit.
const undo = atom({ plugin: 'prompt-bar', key: 'undo' } as const, null)

const REFRESH_MS = 20_000
const MINUTE = 60_000

type Usage = Pick<SessionUsage, 'context' | 'rateLimits' | 'promptCache'>

export const toSnapshot = (usage: Usage, now: number): BarSnapshot => {
  const limit = (kind: string) =>
    usage.rateLimits.find(window => window.kind === kind)?.percentUsed ?? null
  const cache = usage.promptCache

  return {
    context: usage.context.percent ?? null,
    fiveHour: limit('five_hour'),
    sevenDay: limit('seven_day'),
    cacheExpiresAt:
      cache?.isWarm === true && cache.expiresAt !== undefined
        ? cache.expiresAt
        : null,
    now,
  }
}

async function refresh($: EngineInterface, usage?: Usage) {
  const [reading, now] = await Promise.all([
    usage ?? $.session.usage(),
    $.clock.now(),
  ])
  await update($, snapshot, () => toSnapshot(reading, now))
}

// ---------------------------------------------------------------- drawing

type Meter = { key: string; percent: number | null; label: string; short: string }

const meterColor = (percent: number | null): ThemeKey =>
  percent === null
    ? 'inactive'
    : percent >= 90
      ? 'error'
      : percent >= 75
        ? 'warning'
        : 'suggestion'

// The same three steps as raw colors, for the SVG rings of the app surfaces.
const SVG_COLOR: Partial<Record<ThemeKey, string>> = {
  inactive: '#8888884d',
  error: '#e5484d',
  warning: '#e5a50a',
  suggestion: '#8ab4f8',
}
const CACHE_ORANGE = '#d97757'
const TRACK = '#8888884d'

// A ring in one cell for the terminal: empty, quarter, half, three quarters, full.
const GLYPHS = ['○', '◔', '◑', '◕', '●'] as const
export const glyph = (percent: number | null) =>
  GLYPHS[
    percent === null ? 0 : Math.max(0, Math.min(4, Math.round(percent / 25)))
  ] ?? '○'

const ringSvg = (percent: number | null, color: string) => {
  const r = 5.5
  const around = 2 * Math.PI * r
  const filled =
    percent === null ? 0 : (Math.max(0, Math.min(100, percent)) / 100) * around
  const arc =
    filled > 0
      ? `<circle cx="7" cy="7" r="${r}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-dasharray="${filled.toFixed(2)} ${around.toFixed(2)}" transform="rotate(-90 7 7)"/>`
      : ''

  return `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="${r}" fill="none" stroke="${TRACK}" stroke-width="2"/>${arc}</svg>`
}

const percentText = (percent: number | null) =>
  percent === null ? '–%' : `${Math.round(percent)}%`

/** Whole minutes until the cache goes cold, or null when it is cold. */
export const minutesLeft = (snap: BarSnapshot | null) => {
  if (snap?.cacheExpiresAt == null || snap.cacheExpiresAt <= snap.now) {
    return null
  }

  return Math.ceil((snap.cacheExpiresAt - snap.now) / MINUTE)
}

// ------------------------------------------------------------ master prompt

const RULES = `Rewrite the draft into a stronger, more ambitious prompt for a coding agent (Claude Code).
- Keep everything the person asked for: every requirement, name, file, number and constraint. Drop nothing and don't change what they want.
- Open with the task in one plain sentence, then state the real goal behind it: the outcome that would make the result excellent, not merely done.
- Raise the bar the way a senior expert in that field would: the standard to meet, the edge cases and states to handle, and what to read, look at or measure before changing anything.
- Say what done looks like and how to check it: tests to run or add, things to verify, what to report back.
- Be concrete and brief. Use a short numbered list where there are several steps. No headings, filler or flattery.
- Don't invent facts about the project. Where something is unknown, tell the agent to find it out or to ask.
- Write it as the person would send it, addressed to the agent, in the draft's language.
Reply with the rewritten prompt only: no preamble, no explanation, no quotes or code fence around it.`

const forkPrompt = (draft: string) =>
  `[Master prompt] Don't act on this message and don't use tools: you have none for this reply. Answer straight away.

The person has typed the draft below into their prompt box and has not sent it. Rewrite it into the prompt they should send you next, using what you know from this conversation and project (files, stack, decisions, constraints) to make it specific.

${RULES}

<draft>
${draft}
</draft>`

const completePrompt = (draft: string) => `<draft>
${draft}
</draft>`

/** Takes off a code fence or tags a model may wrap its answer in. */
export const clean = (reply: string) => {
  let text = reply.trim()
  const fenced = /^```[\w-]*\n([\s\S]*?)\n```$/.exec(text)
  if (fenced?.[1] !== undefined) text = fenced[1].trim()
  const tagged = /^<(prompt|draft)>\n?([\s\S]*?)\n?<\/\1>$/.exec(text)
  if (tagged?.[2] !== undefined) text = tagged[2].trim()

  return text
}

const whyNot = (result: Exclude<ModelCompleteResult, { isAnswered: true }>) => {
  switch (result.reason) {
    case 'api-error':
      return `the API answered ${result.status ?? 'nothing'} (${result.error})`
    case 'empty-reply':
      return 'the reply was empty'
    case 'aborted':
      return 'the request was cut off'
  }
}

async function completeDraft($: EngineInterface, draft: string) {
  const ask = (model: string) =>
    $.model.complete({
      model,
      system: RULES,
      prompt: completePrompt(draft),
      maxTokens: 4096,
      timeoutMs: 120_000,
    })

  try {
    return await ask(await $.session.model())
  } catch {
    // The session's model name may not resolve for a side call.
    return ask('sonnet')
  }
}

/**
 * The rewrite. With the prompt cache warm it forks the conversation, so it
 * knows the project and reads the conversation from the cache; cold, it sends
 * the draft alone, so it doesn't pay to cache the whole conversation again.
 */
async function rewrite($: EngineInterface, draft: string) {
  const cache = (await $.session.usage()).promptCache

  if (cache?.isWarm === true) {
    const forked = await $.model.fork({ prompt: forkPrompt(draft) })
    if (forked.isAnswered || forked.reason !== 'nothing-to-fork') {
      return forked
    }
  }

  return completeDraft($, draft)
}

async function masterPrompt($: EngineInterface, surface: RenderSurface) {
  if (await read($, isRewriting)) return

  const { text: draft } = await $.prompt.read()
  if (draft.trim() === '') {
    $.ui.toast('Type a draft in the prompt box first, then press Master prompt.')

    return
  }

  await update($, isRewriting, () => true)
  try {
    const result = await rewrite($, draft)
    const text = result.isAnswered ? clean(result.text) : ''
    if (!result.isAnswered || text === '') {
      $.ui.toast(
        `Master prompt failed: ${result.isAnswered ? 'the reply was empty' : whyNot(result)}. Your draft is unchanged.`,
      )

      return
    }

    const copy = () => $.ui.copy({ text, surface })
    const box = await $.prompt.read()
    if (box.text !== draft) {
      const { isCopied } = await copy()
      $.ui.toast(
        `You changed the draft while Master prompt worked, so it was left alone.${isCopied ? ' The rewrite is on your clipboard.' : ''}`,
      )

      return
    }

    const filled = await $.prompt.fill({ text, mode: 'replace' })
    if (!filled.isFilled) {
      const { isCopied } = await copy()
      $.ui.toast(
        `The prompt box didn't take the rewrite.${isCopied ? ' It is on your clipboard.' : ''}`,
      )

      return
    }

    await update($, undo, () => draft)
  } finally {
    await update($, isRewriting, () => false)
  }
}

async function restoreDraft($: EngineInterface) {
  let original = null as string | null
  await update($, undo, previous => {
    original = previous

    return null
  })
  if (original !== null) {
    await $.prompt.fill({ text: original, mode: 'replace' })
  }
}

async function compact($: EngineInterface) {
  try {
    const result = await $.session.compact()
    if ('skip' in result && typeof result.skip === 'string') {
      $.ui.toast(`Compact skipped: ${result.skip}`)
    }
  } catch {
    $.ui.toast("Can't compact while Claude is working. Try again when the turn ends.")
  }
}

// --------------------------------------------------------------- the hooks

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    $.clock.every(REFRESH_MS, () => void refresh($).catch(() => {}))
    await update($, isRewriting, () => false)
    await refresh($).catch(() => {})

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await refresh($, e)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    await update($, undo, () => null)

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const [snap, busy, original] = await Promise.all([
      read($, snapshot),
      read($, isRewriting),
      read($, undo),
    ])
    const isNarrow = e.props.bodyColumns < 90
    const meters: Meter[] = [
      { key: 'context', percent: snap?.context ?? null, label: 'context', short: 'ctx' },
      { key: '5h', percent: snap?.fiveHour ?? null, label: '5h', short: '5h' },
      { key: '7d', percent: snap?.sevenDay ?? null, label: '7d', short: '7d' },
    ]
    const left = minutesLeft(snap)

    const table = $.ui.resolve(e)
    const { Box, Text, Button } = table
    // Real rings where the surface draws SVG; ring glyphs on the terminal.
    const Svg =
      e.surface !== 'terminal' && 'Svg' in table ? table.Svg : undefined

    const ring = (percent: number | null, color: ThemeKey, svgColor: string) =>
      Svg !== undefined ? (
        <Svg source={ringSvg(percent, svgColor)} alt="" width={14} height={14} />
      ) : (
        <Text color={color}>{glyph(percent)}</Text>
      )

    return (
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={2}>
        {meters.map(meter => {
          const color = meterColor(meter.percent)

          return (
            <Box key={meter.key} flexDirection="row" alignItems="center" columnGap={1}>
              {ring(meter.percent, color, SVG_COLOR[color] ?? TRACK)}
              <Text>
                <Text bold>{percentText(meter.percent)}</Text>
                <Text dimColor> {isNarrow ? meter.short : meter.label}</Text>
              </Text>
            </Box>
          )
        })}
        <Box key="cache" flexDirection="row" alignItems="center" columnGap={1}>
          {left === null
            ? ring(null, 'inactive', TRACK)
            : ring(100, 'claude', CACHE_ORANGE)}
          {left === null ? (
            <Text dimColor>{isNarrow ? 'cold' : 'cold cache'}</Text>
          ) : (
            <Text>
              <Text bold>warm {left}m</Text>
              {!isNarrow && <Text dimColor> cache</Text>}
            </Text>
          )}
        </Box>
        <Button
          key="master"
          variant="primary"
          hotkey="m"
          label={busy ? '✦ Rewriting…' : '✦ Master prompt'}
          onPress={press => masterPrompt($, press.surface)}
        />
        {original !== null && !busy && (
          <Button key="undo" hotkey="u" label="↶ Undo" onPress={() => restoreDraft($)} />
        )}
        <Button key="compact" dimColor label="Compact" onPress={() => compact($)} />
      </Box>
    )
  })
}
