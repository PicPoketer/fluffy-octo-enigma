import type { EngineInterface, SessionMessage } from 'claude-code'

// What Master prompt reads before it rewrites a draft. Every read is bounded
// and optional: one that fails is left out, and the rewrite goes on.

const CONVERSATION_ROOM = 24_000
const PROJECT_ROOM = 24_000

const clip = (text: string, room: number) =>
  text.length <= room ? text : `${text.slice(0, room).trimEnd()} [cut]`

const quiet = async <T>(work: () => Promise<T>): Promise<T | null> => {
  try {
    return await work()
  } catch {
    return null
  }
}

// ----------------------------------------------------------- conversation

const target = (input: Record<string, unknown>) => {
  const named = input.file_path ?? input.path ?? input.pattern ?? input.command

  return typeof named === 'string' ? ` ${clip(named.split('\n')[0] ?? '', 120)}` : ''
}

/** The newest messages that fit, oldest first, tool calls as one line each. */
export const renderConversation = (messages: readonly SessionMessage[]) => {
  const kept: string[] = []
  let room = CONVERSATION_ROOM

  for (const message of [...messages].reverse()) {
    const said = message.text
      .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
      .trim()
    const did = message.toolUses.map(
      use => `(${use.tool}${target(use.input)}${use.isError === true ? ', failed' : ''})`,
    )
    if (said === '' && did.length === 0) continue

    const who = message.role === 'user' ? 'Person' : 'Agent'
    const body = [clip(said, message.role === 'user' ? 3_000 : 1_500), ...did.slice(0, 12)]
    const row = `${who}: ${body.filter(line => line !== '').join('\n')}`
    if (row.length > room) break
    room -= row.length
    kept.unshift(row)
  }

  return kept.join('\n\n')
}

// ---------------------------------------------------------------- project

const COMMON = new Set(
  `about above add after again all also and any are back because been before being
  below better but can change code could create does doing done down each file files
  fix for from give good have help here how into it its just like look looks make
  makes more most move much need needs new now only other our out over please put
  really remove same should show some still such sure than that the their them then
  there these they thing things this those too update use user using very want was
  way well were what when where which while who why will with work works would yes
  you your`.split(/\s+/),
)

/** Cuts an ending off a longer word, so "pricing" also finds "price". */
const stem = (word: string) => {
  const cut = word.replace(/(ing|ed|es|s)$/, '')

  return cut.length >= 4 ? cut : word
}

/** The words of the draft worth searching the project for. */
export const keywords = (draft: string) =>
  [
    ...new Set(
      (draft.toLowerCase().match(/[\p{L}\p{N}_][\p{L}\p{N}_-]{2,}/gu) ?? [])
        .filter(word => !COMMON.has(word))
        .map(stem),
    ),
  ].slice(0, 8)

const MANIFESTS = [
  'package.json',
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'Makefile',
  'justfile',
]

// Never opened, even where the draft mentions one.
const PRIVATE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx)|id_[a-z0-9]+|credentials.*|secrets?\..*)$/i

// Matches in these say nothing about where the work is.
const GENERATED = /(^|\/)(package-lock\.json|.*[.-]lock(\..*)?|.*\.(min\.\w+|map|svg|snap))$/i

/** Files ranked by how many of the draft's words they match, rare words first. */
async function matchingFiles(
  git: (...args: string[]) => Promise<string>,
  files: readonly string[],
  words: readonly string[],
) {
  const score = new Map<string, number>()
  const add = (file: string, points: number) =>
    score.set(file, (score.get(file) ?? 0) + points)

  await Promise.all(
    words.map(async word => {
      const inside = (await git('grep', '-l', '-i', '-I', '-F', '-e', word))
        .split('\n')
        .filter(file => file !== '' && !GENERATED.test(file))
      // A word in most of the project says nothing about where the work is.
      if (inside.length <= Math.max(5, files.length * 0.3)) {
        for (const file of inside) add(file, 1 + 1 / inside.length)
      }
      for (const file of files) {
        if (file.toLowerCase().includes(word) && !GENERATED.test(file)) add(file, 2)
      }
    }),
  )

  return [...score]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 15)
    .map(([file]) => file)
}

export async function readProject(
  $: EngineInterface,
  draft: string,
  mentioned: readonly string[],
) {
  const root = await quiet(() => $.session.root())
  if (root === null) return ''

  const git = async (...args: string[]) => {
    const run = await quiet(() =>
      $.process.run(['git', ...args], { cwd: root, timeoutMs: 5_000 }),
    )

    return run?.exitCode === 0 ? run.stdout.trimEnd() : ''
  }
  const open = async (path: string, room: number) => {
    if (PRIVATE.test(path)) return ''
    const at = path.startsWith('/') || path.startsWith('~') ? path : `${root}/${path}`
    const text = await quiet(() => $.fs.read(at, { length: room * 2 }))

    return text === null || text.includes('\0') ? '' : clip(text.trim(), room)
  }

  const [tracked, branch, status, log, guide, manifests, opened] = await Promise.all([
    git('ls-files', '--cached', '--others', '--exclude-standard'),
    git('branch', '--show-current'),
    git('status', '--short'),
    git('log', '--oneline', '-8'),
    open('CLAUDE.md', 6_000),
    Promise.all(MANIFESTS.map(async name => [name, await open(name, 2_500)] as const)),
    Promise.all(
      mentioned.slice(0, 4).map(async path => [path, await open(path, 4_000)] as const),
    ),
  ])
  const files = tracked.split('\n').filter(file => file !== '')
  const matches = await matchingFiles(git, files, keywords(draft))
  // The likeliest few are opened, so the rewrite knows what is really in them.
  const shown = new Set<string>(['CLAUDE.md', ...MANIFESTS, ...mentioned])
  const excerpts = await Promise.all(
    matches
      .filter(file => !shown.has(file))
      .slice(0, 4)
      .map(async file => [file, await open(file, 2_000)] as const),
  )

  const parts: (readonly [title: string, text: string])[] = [
    ['Folder', root.split('/').at(-1) ?? ''],
    ...opened.map(([path, text]) => [`${path} (named in the draft)`, text] as const),
    ['CLAUDE.md', guide],
    ...excerpts,
    ['Files that match words in the draft', matches.join('\n')],
    ...manifests,
    ['Git branch', branch],
    ['Uncommitted changes', clip(status, 1_500)],
    ['Recent commits', log],
    ['Files', files.slice(0, 150).join('\n') + (files.length > 150 ? `\n[${files.length - 150} more]` : '')],
  ]

  return clip(
    parts
      .filter(([, text]) => text !== '')
      .map(([title, text]) => `## ${title}\n${text}`)
      .join('\n\n'),
    PROJECT_ROOM,
  )
}

export async function readConversation($: EngineInterface) {
  const messages = await quiet(() => $.session.messages({ last: 60 }))
  if (messages === null || !Array.isArray(messages)) return ''

  return renderConversation(messages as SessionMessage[])
}

/** Masks keys and tokens; a text that can't be masked is left out. */
export async function mask($: EngineInterface, text: string) {
  if (text === '') return ''

  return (await quiet(() => $.session.redact(text))) ?? ''
}
