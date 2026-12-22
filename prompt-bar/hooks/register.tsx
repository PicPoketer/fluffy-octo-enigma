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
import { mask, readConversation, readProject } from './context'
import {
  clean,
  completePrompt,
  forkPrompt,
  isCommand,
  mentions,
  restoreEssentials,
  REWRITER,
  REWRITER_NAME,
  RULES,
} from './prompt'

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

/** Opus 5.6 with thinking, over the draft and what the mod read for it. */
async function completeDraft($: EngineInterface, draft: string, project: string) {
  const conversation = await mask($, await readConversation($))
  const ask = (model: string) =>
    $.model.complete({
      model,
      system: RULES,
      prompt: completePrompt(draft, { project, conversation }),
      thinking: true,
      effort: 'high',
      // Thinking spends from the same cap as the reply.
      maxTokens: 16_000,
      timeoutMs: 180_000,
    })

  const own = await $.session.model()
  try {
    const result = await ask(REWRITER)
    // An account that can't use the model gets one of these two answers.
    const isUnavailable =
      !result.isAnswered &&
      result.reason === 'api-error' &&
      (result.error === 'model_not_found' || result.error === 'invalid_request')
    if (!isUnavailable || own.includes('opus-5-6')) return result
  } catch (error) {
    // Refused before it was sent: this account or organization blocks it.
    if (own.includes('opus-5-6')) throw error
  }

  $.ui.toast(`${REWRITER_NAME} isn't available here, so Master prompt used this session's model.`)

  return ask(own)
}

/**
 * The rewrite, always by Opus 5.6. Where the session itself runs on it and the
 * prompt cache is warm, a fork reads the whole conversation from the cache.
 * Otherwise the mod sends the recent conversation, so a cold cache or another
 * model never means paying to read the whole conversation again.
 */
async function rewrite($: EngineInterface, draft: string) {
  const [usage, model, facts] = await Promise.all([
    $.session.usage(),
    $.session.model(),
    readProject($, draft, mentions(draft)),
  ])
  const project = await mask($, facts)

  if (usage.promptCache?.isWarm === true && model.includes('opus-5-6')) {
    const forked = await $.model.fork({ prompt: forkPrompt(draft, project) })
    if (forked.isAnswered || forked.reason !== 'nothing-to-fork') {
      return forked
    }
  }

  return completeDraft($, draft, project)
}

async function masterPrompt($: EngineInterface, surface: RenderSurface) {
  if (await read($, isRewriting)) return

  const { text: draft } = await $.prompt.read()
  if (draft.trim() === '') {
    $.ui.toast('Type a draft in the prompt box first, then press Master prompt.')

    return
  }
  if (isCommand(draft)) {
    $.ui.toast('Master prompt leaves slash commands as they are, so your draft is unchanged.')

    return
  }

  await update($, isRewriting, () => true)
  try {
    const result = await rewrite($, draft)
    const reply = result.isAnswered ? clean(result.text) : ''
    const text = reply === '' ? '' : restoreEssentials(draft, reply)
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
