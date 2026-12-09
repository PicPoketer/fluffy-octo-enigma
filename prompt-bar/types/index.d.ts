// The figures the bar draws, copied from Claude Code's own usage reading.
// Every percent is 0-100, or null while Claude Code has no reading for it.
export type BarSnapshot = {
  /** How full the context window is. */
  context: number | null
  /** How much of the 5-hour usage limit is used. */
  fiveHour: number | null
  /** How much of the 7-day usage limit is used. */
  sevenDay: number | null
  /** When the prompt cache goes cold, in $.clock.now() milliseconds. */
  cacheExpiresAt: number | null
  /** The time of the reading, in $.clock.now() milliseconds. */
  now: number
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-bar': {
      snapshot: Shaped<BarSnapshot | null>
      isRewriting: boolean
      undo: string | null
    }
  }
}
