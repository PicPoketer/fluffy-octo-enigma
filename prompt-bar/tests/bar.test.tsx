import { expect, mock, test } from 'claude-code/testing'
import type { On, SessionUsage } from 'claude-code'

const MINUTE = 60_000
const T0 = 1_800_000_000_000

const BAND = {
  plugin: 'prompt-bar',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const USAGE_ZERO = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
}

// What Claude Code reports: 9% context, 5% of the 5-hour window, 42% of the
// 7-day one, and a cache that is warm for 53 more minutes.
const usageAt = (now: number, cacheMinutes: number | null): SessionUsage => ({
  startedAt: T0 - 3_600_000,
  context: { tokens: 18_000, window: 200_000, percent: 9 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 5 },
    { kind: 'seven_day', percentUsed: 42 },
  ],
  promptCache:
    cacheMinutes === null
      ? undefined
      : {
          isWarm: true,
          ttl: '1h',
          expiresAt: now + cacheMinutes * MINUTE,
        },
})

// Stands in for the engine: usage readings, the prompt box, the model.
function engine(on: On, options: { cacheMinutes: number | null; draft: string }) {
  const clock = mock.clock(on, { now: T0 })
  const expiresAt =
    options.cacheMinutes === null ? null : T0 + options.cacheMinutes * MINUTE
  const world = {
    box: options.draft,
    fills: [] as string[],
    copies: [] as string[],
    toasts: [] as string[],
    completes: [] as string[],
    forks: [] as string[],
    reply: 'Add a pricing section with three plans. The real goal is signups.',
    changeDraftDuringRewrite: false,
    isOverloaded: false,
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.usage', () => {
    const now = clock.now()
    const isWarm = expiresAt !== null && expiresAt > now
    const usage = usageAt(now, null)

    return {
      value: isWarm
        ? { ...usage, promptCache: { isWarm, ttl: '1h' as const, expiresAt } }
        : usage,
    }
  })
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('prompt.read', () => ({ value: { text: world.box, cursor: world.box.length } }))
  on('prompt.fill', (_, e) => {
    world.fills.push(e.text)
    world.box = e.text

    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('ui.copy', (_, e) => {
    world.copies.push(e.text)

    return { value: { isCopied: true } }
  })
  on('ui.toast', (_, e) => {
    world.toasts.push(String(e.text))

    return { value: undefined }
  })
  on('model.complete', (_, e) => {
    world.completes.push(e.prompt)
    if (world.changeDraftDuringRewrite) world.box += ' and a FAQ'
    if (world.isOverloaded) {
      return {
        value: {
          isAnswered: false as const,
          reason: 'api-error' as const,
          status: 529,
          error: 'overloaded' as const,
          usage: USAGE_ZERO,
        },
      }
    }

    return { value: { isAnswered: true as const, text: world.reply, usage: USAGE_ZERO } }
  })
  on('model.fork', (_, e) => {
    world.forks.push(e.prompt)

    return { value: { isAnswered: true, text: world.reply, usage: USAGE_ZERO } }
  })

  return { clock, world }
}

const shown = async (ui: { findAll: (q: { type: string }) => Promise<{ text: string }[]> }) =>
  (await ui.findAll({ type: 'Text' })).map(t => t.text).join(' | ')

test('the bar shows the rings and a warm cache, on every surface', async ($, on) => {
  engine(on, { cacheMinutes: 53, draft: '' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const text = await shown(ui)

    expect(text).toContain('9%')
    expect(text).toContain('context')
    expect(text).toContain('5%')
    expect(text).toContain('5h')
    expect(text).toContain('42%')
    expect(text).toContain('7d')
    expect(text).toContain('warm 53m')
    expect(text).toContain('cache')
    expect((await ui.find({ key: 'master' }))?.props.label).toBe('✦ Master prompt')
    expect(await ui.find({ key: 'undo' })).toBeUndefined()
    if (surface === 'terminal') {
      expect(await ui.find({ type: 'Svg' })).toBeUndefined()
      expect(text).toContain('◑')
    } else {
      expect(await ui.findAll({ type: 'Svg' })).toHaveLength(4)
    }
    await ui.unmount()
  }
})

test('the cache counts down and goes cold, with no model call', async ($, on) => {
  const { clock, world } = engine(on, { cacheMinutes: 2, draft: '' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect(await shown(ui)).toContain('warm 2m')
  await clock.advance(60_000)
  expect(await shown(ui)).toContain('warm 1m')
  await clock.advance(80_000)
  expect(await shown(ui)).toContain('cold cache')
  expect(world.completes).toHaveLength(0)
  expect(world.forks).toHaveLength(0)
  await ui.unmount()
})

test('a measurement from the engine moves the rings at once', async ($, on) => {
  engine(on, { cacheMinutes: null, draft: '' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect(await shown(ui)).toContain('cold cache')
  await $.session.measure({
    context: { tokens: 180_000, window: 200_000, percent: 91 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 77 },
      { kind: 'seven_day', percentUsed: 42 },
    ],
    promptCache: { isWarm: true, ttl: '1h', expiresAt: T0 + 60 * MINUTE },
    changed: ['context', 'rateLimits', 'promptCache'],
  })
  const text = await shown(ui)
  expect(text).toContain('91%')
  expect(text).toContain('77%')
  expect(text).toContain('warm 60m')
  const colors = (await ui.findAll({ type: 'Text' })).map(t => t.props.color)
  expect(colors).toContain('error')
  expect(colors).toContain('warning')
  await ui.unmount()
})

test('with no readings yet the bar says so instead of 0%', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] },
  }))
  mock.clock(on, { now: T0 })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const text = await shown(ui)

  expect(text).toContain('–%')
  expect(text).not.toContain('0%')
  expect(text).toContain('cold cache')
  await ui.unmount()
})

test('Master prompt with a cold cache rewrites the draft alone', async ($, on) => {
  const { world } = engine(on, { cacheMinutes: null, draft: 'add a pricing section with three plans' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    world.box = 'add a pricing section with three plans'
    world.fills.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'master' })

    expect(world.forks).toHaveLength(0)
    expect(world.completes.at(-1)).toContain('add a pricing section with three plans')
    expect(world.fills).toEqual([world.reply])
    expect(world.box).toBe(world.reply)

    // Undo puts the original draft back, then goes away.
    expect(await ui.find({ key: 'undo' })).toBeDefined()
    await ui.press({ key: 'undo' })
    expect(world.box).toBe('add a pricing section with three plans')
    expect(await ui.find({ key: 'undo' })).toBeUndefined()
    await ui.unmount()
  }
})

test('Master prompt with a warm cache reads the conversation through a fork', async ($, on) => {
  const { world } = engine(on, { cacheMinutes: 30, draft: 'make it faster' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })

  expect(world.completes).toHaveLength(0)
  expect(world.forks).toHaveLength(1)
  expect(world.forks[0]).toContain('<draft>\nmake it faster\n</draft>')
  expect(world.box).toBe(world.reply)
  await ui.unmount()
})

test('Master prompt with an empty box says so and calls nothing', async ($, on) => {
  const { world } = engine(on, { cacheMinutes: null, draft: '   ' })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })

  expect(world.completes).toHaveLength(0)
  expect(world.fills).toHaveLength(0)
  expect(world.toasts.at(-1)).toContain('Type a draft')
  await ui.unmount()
})

test('a draft changed during the rewrite is kept, the rewrite copied', async ($, on) => {
  const { world } = engine(on, { cacheMinutes: null, draft: 'add a pricing section' })
  world.changeDraftDuringRewrite = true
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })

  expect(world.fills).toHaveLength(0)
  expect(world.box).toBe('add a pricing section and a FAQ')
  expect(world.copies).toEqual([world.reply])
  expect(world.toasts.at(-1)).toContain('clipboard')
  await ui.unmount()
})

test('a failed model call leaves the draft alone and says why', async ($, on) => {
  const { world } = engine(on, { cacheMinutes: null, draft: 'fix the navbar' })
  world.isOverloaded = true
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })

  expect(world.fills).toHaveLength(0)
  expect(world.box).toBe('fix the navbar')
  expect(world.toasts.at(-1)).toContain('529')
  expect((await ui.find({ key: 'master' }))?.props.label).toBe('✦ Master prompt')
  await ui.unmount()
})

test('the bar steps aside for a survey', async ($, on) => {
  engine(on, { cacheMinutes: null, draft: '' })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    ...BAND,
    props: { ...BAND.props, hasSurvey: true },
    surface: 'terminal',
  })

  expect(await shown(ui)).toBe('engine')
  await ui.unmount()
})
