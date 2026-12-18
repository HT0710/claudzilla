// Short lowercase tag from the root folder name; long names keep their first real word.
export function projectTag(root: string): string {
  const dir = (root.split('/').filter(Boolean).pop() ?? '').toLowerCase()
  if (dir.length <= 10) return dir
  const words = dir.split(/[-_.]/).filter(Boolean)
  return (words.find((w) => w.length > 2) ?? words[0] ?? '').slice(0, 10)
}

export function pickName(reply: string): string | undefined {
  const name = reply.trim().toLowerCase()
  return /^\p{L}{3,24}$/u.test(name) ? name : undefined
}

// Digits allowed after the first word: a task number such as goal-3 outweighs telling it from herald's clash suffix.
// A title that starts with the project tag drops it, as the tag goes in front once; the tag was one of its 2 to 4 words.
export function pickTask(reply: string, tag = ''): string | undefined {
  let title = reply.trim().toLowerCase()
  const tagged = !!tag && title.startsWith(`${tag}-`)
  if (tagged) title = title.slice(tag.length + 1)
  const words = tagged ? /^\p{L}+(-[\p{L}\d]+){0,2}$/u : /^\p{L}+(-[\p{L}\d]+){1,3}$/u
  return title.length <= 32 && words.test(title) ? title : undefined
}

export function isSkip(reply: string): boolean {
  return reply.trim().toUpperCase() === 'SKIP'
}

export const NAMES: readonly string[] = [
  'peter', 'oliver', 'emma', 'liam', 'sophia', 'noah', 'ava', 'lucas', 'mia', 'ethan',
  'nora', 'felix', 'clara', 'hugo', 'iris', 'oscar', 'ruby', 'leo', 'maya', 'theo',
  'ella', 'jack', 'zoe', 'owen', 'lily', 'ryan', 'anna', 'adam', 'eva', 'finn',
  'ivy', 'ben', 'ruth', 'carl', 'dana', 'eric', 'gina', 'hank', 'jade', 'kyle',
  'lena', 'marco', 'nina', 'omar', 'paula', 'quinn', 'rosa', 'sam', 'tara', 'vera',
  'juliet', 'murphy', 'alice', 'arthur', 'beatrix', 'bella', 'bruno', 'caleb', 'chloe', 'colin',
  'daisy', 'daniel', 'diana', 'edgar', 'edith', 'elena', 'elliot', 'felicity', 'flora', 'frank',
  'george', 'grace', 'hazel', 'henry', 'holly', 'ian', 'irene', 'isaac', 'jasper', 'jonah',
  'josie', 'julia', 'karl', 'kate', 'laura', 'leon', 'lucy', 'luna', 'magnus', 'mabel',
  'marcus', 'martha', 'max', 'miles', 'molly', 'nathan', 'nell', 'ned', 'olive', 'otto',
  'pablo', 'pearl', 'penny', 'percy', 'philip', 'poppy', 'rachel', 'ralph', 'rex', 'rita',
  'robin', 'rufus', 'sage', 'sarah', 'simon', 'sophie', 'stella', 'susan', 'tess', 'thomas',
  'toby', 'uma', 'victor', 'viola', 'walter', 'wanda', 'wendy', 'xavier', 'yara', 'yusuf',
  'zack', 'zara', 'amos', 'basil', 'carmen', 'cecil', 'dora', 'doris', 'enzo', 'ezra',
  'fiona', 'gus', 'hector', 'igor', 'ingrid', 'june', 'kai', 'lars', 'mona', 'nico',
]

// taken holds lowercase full names.
export function freeName(tag: string, taken: ReadonlySet<string>, rand = Math.random): string | undefined {
  // Random, not list order: taken holds live sessions only, so the first free name repeats.
  const free = NAMES.filter((n) => !taken.has(`${tag}-${n}`))
  const name = free[Math.floor(rand() * free.length)]
  return name && `${tag}-${name}`
}

// taken holds lowercase full names.
export function numbered(full: string, taken: ReadonlySet<string>): string {
  let n = 2
  while (taken.has(`${full}-${n}`)) n++
  return `${full}-${n}`
}

// primer's handoff note starts with this and puts the user's ask after ASK.
const NOTE_HEAD = '# Handoff from '
const ASK = "\n\n## User's ask\n\n"
// shortcut: misses primer's `@<note file> <ask>` form, sent only when its submit fails; read that file here if the form shows up.
export const isNote = (text: string) => text.startsWith(NOTE_HEAD)

// The user's words in a prompt: after a handoff note only its ask, none when the note has no ask.
export function askOf(text: string): string | undefined {
  if (!isNote(text)) return text
  const at = text.lastIndexOf(ASK)
  return at < 0 ? undefined : text.slice(at + ASK.length).trim()
}

// A handed-off session carries on its parent's work: the parent's name, numbered by its place in the chain.
// A note with no chain line was written by the chain's root, so its session is the 2nd.
// The last chain line counts: a compact summary above the Chain section can quote an older one.
export function chainName(parent: string, note: string): string {
  const at = note.lastIndexOf(ASK)
  const n = Number([...(at < 0 ? note : note.slice(0, at)).matchAll(/^This is session (\d+) of a chain\./gm)].at(-1)?.[1] ?? 2)
  const own = `-${n - 1}`
  return `${n > 2 && parent.endsWith(own) ? parent.slice(0, -own.length) : parent}-${n}`
}
