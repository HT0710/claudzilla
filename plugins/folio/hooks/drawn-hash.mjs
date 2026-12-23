// One reply text as a short key, shared by register.tsx and stop-wait.mjs so both name a drawn reply the same way.
// Rule and blank lines are left out: the drawn text has frame lines around a TL;DR that Stop's text lacks.
export function drawnHash(text) {
  const kept = text.replace(/<br\s*\/?>/gi, ' · ').split('\n').filter(l => !/^([━─┈\s]*|\s*-{3,}\s*)$/.test(l)).join('\n')
  let h = 0x811c9dc5
  for (let i = 0; i < kept.length; i++) h = Math.imul(h ^ kept.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}
