#!/usr/bin/env bash
# Cost trace tests: claude/hooks/cost-trace.mjs.
#   bash tests/cost-trace.test.sh
set -uo pipefail
set +B # bash 3.2 (macOS) brace-expands {a, b} inside the quoted js snippets
export TZ=UTC
REPO="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
. "$REPO/tests/lib.sh"
SCRIPT="$REPO/claude/hooks/cost-trace.mjs"
FX="$REPO/tests/fixtures/cost-trace"
export CLAUDE_CONFIG_DIR="$TMP/cfg"
mkdir -p "$CLAUDE_CONFIG_DIR"

js() { SCRIPT="$SCRIPT" FX="$FX" node --input-type=module -e "const m = await import(process.env.SCRIPT); const fs = await import('node:fs'); const A = fs.existsSync(process.env.FX + '/projects/-proj-a/s-a.jsonl') ? fs.readFileSync(process.env.FX + '/projects/-proj-a/s-a.jsonl', 'utf8') : ''; const out = (v) => console.log(JSON.stringify(v)); $1"; }

O=claude-opus-5-5 H=claude-haiku-5-5
check_eq "costOf: Opus 5.5 input price" 4 "$(js "out(m.costOf('$O', {input_tokens: 1e6}))")"
check_eq "costOf: Sonnet 5.5 output price" 10 "$(js "out(m.costOf('claude-sonnet-5-5', {output_tokens: 1e6}))")"
check_eq "costOf: Opus 5.6 input price" 4 "$(js "out(m.costOf('claude-opus-5-6', {input_tokens: 1e6}))")"
check_eq "costOf: Sonnet 5.6 output price" 10 "$(js "out(m.costOf('claude-sonnet-5-6', {output_tokens: 1e6}))")"
check_eq "costOf: Haiku 5.5 cache read" 0.001 "$(js "out(+m.costOf('$H', {cache_read_input_tokens: 1e5}).toFixed(4))")"
check_eq "costOf: Haiku over 100K cache read is 5x" 0.05 "$(js "out(+m.costOf('$H', {cache_read_input_tokens: 1e6}).toFixed(4))")"
check_eq "costOf: cache writes split, 1.25x and 2x" 6.2 "$(js "out(+m.costOf('$O', {cache_creation_input_tokens: 1e6, cache_creation: {ephemeral_5m_input_tokens: 6e5, ephemeral_1h_input_tokens: 4e5}}).toFixed(4))")"
check_eq "costOf: write with no split is 5 minute" 5 "$(js "out(m.costOf('$O', {cache_creation_input_tokens: 1e6}))")"
check_eq "costOf: Haiku over 100K prompt tokens" 0.1 "$(js "out(+m.costOf('$H', {input_tokens: 2e5}).toFixed(4))")"
check_eq "costOf: Haiku at exactly 100K is standard" 0.01 "$(js "out(+m.costOf('$H', {input_tokens: 1e5}).toFixed(4))")"
check_eq "costOf: unknown model" '"undefined"' "$(js "out(m.costOf('claude-foo-1', {input_tokens: 1e6}) ?? 'undefined')")"
check_eq "costOf: family name alone is not a price" '"undefined"' "$(js "out(m.costOf('claude-opus-9-9', {input_tokens: 1e6}) ?? 'undefined')")"
check_eq "costOf: OpenRouter id gets the Anthropic price" 4 "$(js "out(m.costOf('anthropic/claude-opus-5.5', {input_tokens: 1e6}))")"
check_eq "costOf: non-standard speed is unpriced" '"undefined"' "$(js "out(m.costOf('$O', {input_tokens: 1e6, speed: 'fast'}) ?? 'undefined')")"
check_eq "costOf: missing speed is standard" 4 "$(js "out(m.costOf('$O', {input_tokens: 1e6}))")"
check_eq "costOf: Opus 4.8 input price" 5 "$(js "out(m.costOf('claude-opus-4-8', {input_tokens: 1e6}))")"
check_eq "costOf: Fable 5.1 cache read" 0.25 "$(js "out(m.costOf('claude-fable-5-1', {cache_read_input_tokens: 1e6}))")"
check_eq "costOf: Opus 4.8 cache read is 0.1x input" 0.5 "$(js "out(m.costOf('claude-opus-4-8', {cache_read_input_tokens: 1e6}))")"
check_eq "parseLines: last line per id wins" '[25]' "$(js "out(m.parseLines(A).requests.filter(r => r.id === 'm1').map(r => r.usage.output_tokens))")"
check_eq "parseLines: unfinished request (stop_reason null) is not billed" '["c"]' "$(js "const ln = (id, sr, c) => JSON.stringify({ type: 'assistant', timestamp: '2026-11-12T10:00:00.000Z', message: { id, model: 'claude-opus-5-5', stop_reason: sr, content: c, usage: { output_tokens: 3 } } }); const r = m.parseLines([ln('a', null, [{ type: 'thinking' }]), ln('b', null, [{ type: 'tool_use' }]), ln('c', 'end_turn', [{ type: 'thinking' }])].join('\\n')).requests.map(q => q.id); out(r)")"
check_eq "parseLines: synthetic skipped" false "$(js "out(m.parseLines(A).requests.some(r => r.model === '<synthetic>'))")"
check_eq "parseLines: prompts (queued and suggestion_accepted count; rest excluded)" '["p1","p2"]' "$(js "out(m.parseLines(A).prompts.map(p => p.uuid))")"
check_eq "parseLines: torn last line adds nothing" true "$(js "out(m.parseLines(A + '\n{\"type\":\"assi').requests.length === m.parseLines(A).requests.length)")"
check_eq "parseLines: cost-state kept" 2.5 "$(js "out(m.parseLines(A).costStates[0].totalCostUSD)")"
check_eq "parseLines: lastType" '"cost-state"' "$(js "out(m.parseLines(A).lastType)")"
check_eq "parseLines: routing text" true "$(js "const r = m.parseLines(A).routing; out(r.startsWith('# Agent routing') && !r.includes('Other heading'))")"
check_eq "parseLines: Steward heading counts as routing" '"# Steward (agent routing) body"' "$(js "const q = JSON.stringify({ hookSpecificOutput: { additionalContext: 'pre # Steward (agent routing) body' } }); out(m.parseLines(JSON.stringify({ type: 'attachment', timestamp: '2026-11-22T10:00:00.000Z', attachment: { hookEvent: 'SessionStart', stdout: q } })).routing)")"
check "parseLines: routing only from SessionStart hook output" [ "$(js "const ln = (o) => JSON.stringify({ timestamp: '2026-11-12T10:00:00.000Z', ...o }); const q = '# Agent routing\\nx'; out([m.parseLines([ln({ type: 'user', uuid: 'u', message: { content: q } }), ln({ type: 'attachment', attachment: { hookEvent: 'SessionStart', stdout: q } }), ln({ type: 'attachment', attachment: { hookEvent: 'Stop', stdout: JSON.stringify({ hookSpecificOutput: { additionalContext: q } }) } })].join('\\n')).routing, m.parseLines(ln({ type: 'attachment', attachment: { hookEvent: 'SessionStart', stdout: JSON.stringify({ hookSpecificOutput: { additionalContext: 'a\\n' + q } }) } })).routing])")" = '[null,"# Agent routing\nx"]' ]
check_eq "activeMs: gap capped at 5 minutes" 360000 "$(js "out(m.activeMs([0, 60000, 960000]))")"
check_eq "activeMs: no gaps" 0 "$(js "out(m.activeMs([]))")"
check_eq "parseMeta: bad JSON" null "$(js "out(m.parseMeta('{'))")"
check_eq "parseMeta: fields" 2 "$(js "out(m.parseMeta('{\"agentType\":\"Explore\",\"description\":\"d\",\"spawnDepth\":2,\"effort\":null}').spawnDepth)")"

U="const u = {input_tokens: 2, output_tokens: 100, cache_read_input_tokens: 5000, cache_creation_input_tokens: 300}; const near = (a, b) => Math.abs(a - b) < 1e-9;"
check_eq "priceOf: priced id is costOf" true "$(js "$U out(m.priceOf('$O', u) === m.costOf('$O', u))")"
check_eq "priceOf: unknown version falls back to the family" true "$(js "$U out(m.priceOf('claude-opus-9', u) === m.costOf('$O', u))")"
check_eq "priceOf: no family is unpriced" '"undefined"' "$(js "$U out(m.priceOf('claude-x-9', u) ?? 'undefined')")"
check_eq "priceOf: fast mode at standard rates" true "$(js "$U out(m.priceOf('$O', { ...u, speed: 'fast' }) === m.costOf('$O', u))")"
check_eq "attribute: unpriced id gives no rows" '[0,1]' "$(js "$U const r = m.attribute([{ session: 's', ts: 1, model: 'claude-x-9', usage: u, agent: null }]); out([r.rows.length, r.unpriced])")"
MISS="const near = (a, b) => Math.abs(a - b) < 1e-9; const mk = (ts, usage, agent = null) => ({ session: 's', ts, model: '$O', usage, agent }); const p0 = { input_tokens: 2, cache_read_input_tokens: 100000 }; const miss = { input_tokens: 2, output_tokens: 100, cache_creation_input_tokens: 50000 }; const w = m.priceOf('$O', { cache_creation_input_tokens: 50000, cache_creation: undefined }); const by = (rows, c) => rows.filter(x => x.cause === c);"
check_eq "attribute: a cache miss splits into cacheReread and chat" '[true,true,true]' "$(js "$MISS const rows = m.attribute([mk(1, p0), mk(2, miss)]).rows.filter(x => x.ts === 2); out([near(by(rows, 'cacheReread')[0].usd, w), near(by(rows, 'chat')[0].usd, m.priceOf('$O', miss) - w), near(rows.reduce((a, x) => a + x.usd, 0), m.priceOf('$O', miss))])")"
check_eq "attribute: first main response is never a miss" '["chat"]' "$(js "$MISS out(m.attribute([mk(2, miss)]).rows.map(x => x.cause))")"
check_eq "attribute: a normal read is chat" '["chat","chat"]' "$(js "$MISS out(m.attribute([mk(1, p0), mk(2, { ...miss, cache_read_input_tokens: 20000 })]).rows.map(x => x.cause))")"
check_eq "attribute: agent responses are agents" '["agents"]' "$(js "$MISS out(m.attribute([mk(1, miss, 'a1')]).rows.map(x => x.cause))")"
check_eq "attribute: first reply after a compaction goes to compaction" '[true,true,false,true]' "$(js "$MISS const r = m.attribute([mk(1, p0), mk(6, miss), mk(7, miss)], [{ session: 's', ts: 5 }]).rows; const a = r.filter(x => x.ts === 6); out([near(by(a, 'compaction')[0].usd, w), near(by(a, 'chat')[0].usd, m.priceOf('$O', miss) - w), by(a, 'cacheReread').length > 0, by(r.filter(x => x.ts === 7), 'cacheReread').length > 0])")"
check_eq "attribute: a boundary with no reply after it adds no row" '["chat"]' "$(js "$MISS out(m.attribute([mk(1, p0)], [{ session: 's', ts: 5 }]).rows.map(x => x.cause))")"
check_eq "attribute: rows of every response sum to its price" true "$(js "$MISS const rs = [mk(1, p0), mk(2, miss), mk(6, miss), mk(7, { ...miss, cache_read_input_tokens: 20000 }), mk(8, miss, 'a1')]; const rows = m.attribute(rs, [{ session: 's', ts: 5 }]).rows; out(rs.every(r => near(rows.filter(x => x.ts === r.ts).reduce((a, x) => a + x.usd, 0), m.priceOf('$O', r.usage))))")"
PRE="const PRJ = process.env.FX + '/projects/-proj-a'; const path = await import('node:path'); const files = fs.readdirSync(PRJ).filter(f => f.endsWith('.jsonl')).sort().map((f, i) => ({ sessionId: f.slice(0, -6), name: f, mtime: 1000 + i, parsed: m.parseLines(fs.readFileSync(PRJ + '/' + f, 'utf8')) })); const agents = []; for (const f of files) { const d = PRJ + '/' + f.sessionId + '/subagents'; if (!fs.existsSync(d)) continue; for (const a of fs.readdirSync(d).filter(x => x.endsWith('.jsonl')).sort()) { const id = a.slice(6, -6); const mp = d + '/agent-' + id + '.meta.json'; agents.push({ agentId: id, parentSession: f.sessionId, name: a, mtime: 5, parsed: m.parseLines(fs.readFileSync(d + '/' + a, 'utf8')), meta: fs.existsSync(mp) ? m.parseMeta(fs.readFileSync(mp, 'utf8')) : null }); } } const own = m.owners(files, new Map()); const asm = (run) => m.assembleRun({ run, project: '-proj-a', files: files.filter(f => f.parsed.costStates.some(c => c.startTime === run)), agents, owners: own }); const near = (a, b) => Math.abs(a - b) < 1e-9;"
RA=1794474000000 RO=1794472800000 RC1=1794483000000 RC2=1794486600000
check_eq "assembleRun: run total is the largest cost-state" '[5,1]' "$(js "$PRE out([asm($RC1).session.costUsd, asm($RC2).session.costUsd])")"
check_eq "runOf: largest startTime at or before ts" '[1794479400000,null]' "$(js "out([m.runOf([1794474000000, 1794479400000], 1794480000000), m.runOf([1794474000000], 1794473000000)])")"
check "owners: earliest unique line owns" [ "$(js "$PRE out(['m1','p1'].map(k => [own.get(k).sessionId, own.get(k).run]))")" = '[["s-a",'$RA'],["s-a",'$RA']]' ]
check "owners: copy before its run belongs to the earlier file" [ "$(js "$PRE out([own.get('m0').sessionId, own.get('m0').run])")" = '["s-old",'$RO']' ]
check "owners: input order has no effect" js "$PRE const E = (o) => [...o].sort((a, b) => a[0] < b[0] ? -1 : 1); (await import('node:assert')).deepStrictEqual(E(m.owners(files, new Map())), E(m.owners([...files].reverse(), new Map())))"
check_eq "owners: no run" '["s-x",null]' "$(js "$PRE out([own.get('m-x').sessionId, own.get('m-x').run])")"
check_eq "owners: tie goes to the lower sessionId" '["s-1","s-1"]' "$(js "const mk = (id) => ({ sessionId: id, parsed: m.parseLines(JSON.stringify({ type: 'user', uuid: 'shared', timestamp: '2026-11-12T10:00:00.000Z', turnOrigin: 'human', message: { content: 'x' } })) }); out([m.owners([mk('s-2'), mk('s-1')], new Map()).get('shared').sessionId, m.owners([mk('s-1'), mk('s-2')], new Map()).get('shared').sessionId])")"
check_eq "owners: a fork started after the request does not own its copy" '["orig",true]' "$(js "const t = (h) => '2026-11-12T' + h + ':00.000Z'; const L = (o) => JSON.stringify(o); const req = L({ type: 'assistant', uuid: 'u1', timestamp: t('10:00'), message: { id: 'r', model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { output_tokens: 1 } } }); const cs = (h, usd) => L({ type: 'cost-state', startTime: Date.parse(t(h)), totalCostUSD: usd, totalAPIDuration: 1 }); const usr = (u, h) => L({ type: 'user', uuid: u, timestamp: t(h), message: { content: 'x' } }); const mk = (id, ls) => ({ sessionId: id, parsed: m.parseLines(ls.join('\\n')) }); const o = m.owners([mk('orig', [req, usr('u3', '10:30'), cs('09:00', 1)]), mk('fork', [req, usr('u2', '10:15'), cs('10:10', 0.1)])], new Map()).get('r'); out([o.sessionId, o.run === Date.parse(t('09:00'))])")"
check_eq "owners and agents: a zero-cost process owns no request" '[true,[true]]' "$(js "const t = (h) => '2026-11-12T' + h + ':00.000Z'; const L = (o) => JSON.stringify(o); const req = (id, h) => L({ type: 'assistant', uuid: 'u' + id, timestamp: t(h), message: { id, model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { output_tokens: 1 } } }); const cs = (h, usd) => L({ type: 'cost-state', startTime: Date.parse(t(h)), totalCostUSD: usd, totalAPIDuration: usd ? 1 : 0 }); const f = { sessionId: 's', name: 's.jsonl', mtime: 1, parsed: m.parseLines([req('r', '10:20'), cs('10:10', 0), cs('10:00', 2)].join('\\n')) }; const ag = { agentId: 'agent-a', parentSession: 's', name: 'a', mtime: 1, parsed: m.parseLines(req('ra', '10:25')), meta: null }; const run = Date.parse(t('10:00')); const own = m.owners([f], new Map()); const r = m.assembleRun({ run, project: 'p', files: [f], agents: [ag], owners: own }); out([own.get('r').run === run, r.agents.map(a => a.run === run)])")"
check_eq "assembleRun: an unpriced agent request does not drop the priced ones" '[4,1,null]' "$(js "const t = (h) => '2026-11-12T' + h + ':00.000Z'; const L = (o) => JSON.stringify(o); const req = (id, h, model) => L({ type: 'assistant', uuid: 'u' + id, timestamp: t(h), message: { id, model, stop_reason: 'end_turn', usage: { input_tokens: 1e6 } } }); const cs = L({ type: 'cost-state', startTime: Date.parse(t('10:00')), totalCostUSD: 4, totalAPIDuration: 1 }); const f = { sessionId: 's', name: 's.jsonl', mtime: 1, parsed: m.parseLines(cs) }; const ag = { agentId: 'agent-a', parentSession: 's', name: 'a', mtime: 1, parsed: m.parseLines([req('r1', '10:20', 'claude-opus-5-5'), req('r2', '10:21', 'claude-foo-1')].join('\\n')), meta: null }; const run = Date.parse(t('10:00')); const r = m.assembleRun({ run, project: 'p', files: [f], agents: [ag], owners: m.owners([f], new Map()) }); out([r.session.agentUsd, r.session.unpriced, r.agents[0].usd])")"
check_eq "assembleRun: request keys carry their ts" true "$(js "$PRE const k = asm($RA).keys.find(k => k.key === 'm1'); out(k.ts === files.find(f => f.sessionId === 's-a').parsed.requests.find(r => r.id === 'm1').ts)")"
check_eq "owners: a logged row keeps its ts" 5 "$(js "out(m.owners([], new Map([['k', { type: 'request', sessionId: 's', run: 1, model: 'x', ts: 5, usd: 1 }]])).get('k').ts)")"
check_eq "assembleRun: each key counted once" '[3,true]' "$(js "$PRE const s = asm($RA).session; out([s.prompts, near(s.mainUsd, 0.00074)])")"
check_eq "assembleRun: run s-old ignores the s-b copy" true "$(js "$PRE out(near(asm($RO).session.mainUsd, 0.01))")"
check_eq "assembleRun: untracked is signed" true "$(js "$PRE out(near(asm($RC2).session.untrackedUsd, -1.02))")"
check "agent: active time, prompt, run" [ "$(js "$PRE const a = asm($RA).agents.find(a => a.id === 'x'); out([a.activeMs, a.prompt, a.run])")" = '[360000,1,'$RA']' ]
check_eq "agent: effort from lines, depth from meta" '["high",2]' "$(js "$PRE const a = asm($RA).agents.find(a => a.id === 'y'); out([a.effort, a.depth])")"
check_eq "agent: no meta" '["unknown",null,"",null,1]' "$(js "$PRE const r = asm($RA); const a = r.agents.find(a => a.id === 'z'); out([a.type, a.depth, a.description, a.usd, r.session.unpriced])")"
check_eq "assembleRun: synthetic lines add no tokens" false "$(js "$PRE out('<synthetic>' in asm($RA).session.tokens)")"
check_eq "assembleRun: routing on with hash, off without" '[true,true,false,null]' "$(js "$PRE const a = asm($RA).session, o = asm($RO).session; out([a.routing, /^[0-9a-f]{8}\$/.test(a.routingHash), o.routing, o.routingHash])")"
check_eq "assembleRun: zero prompts" 0 "$(js "$PRE out(asm($RC1).session.prompts)")"
check_eq "assembleRun: null-run key is returned" '[["m-x",null]]' "$(js "$PRE out(asm(1794474600000).keys.map(k => [k.key, k.run]))")"
check_eq "assembleRun: null-run agent kept once, with and without requests or parent" '[[["e",null,0.0002,0],["f",null,0,0],["g",null,0,0]],0]' "$(js "$PRE const mk = (id, ts, parent) => ({ agentId: 'agent-' + id, parentSession: parent, name: id, mtime: 5, parsed: m.parseLines(ts ? JSON.stringify({ type: 'assistant', uuid: 'u' + id, timestamp: ts, message: { id: 'i' + id, model: 'claude-opus-5-5', usage: { output_tokens: 10 } } }) : ''), meta: null }); const ag = [mk('e', '2026-11-12T09:05:00.000Z', 's-x'), mk('f', null, 's-x'), mk('g', null, 'ghost')]; const f = (run) => m.assembleRun({ run, project: 'p', files: files.filter(x => x.parsed.costStates.some(c => c.startTime === run)), agents: ag, owners: own }); const r = f(1794474600000); out([r.agents.map(a => [a.id, a.run, a.usd, a.activeMs]), r.session.agentUsd])")"
check_eq "assembleRun: logged null-run key with owner absent" true "$(js "$PRE const lg = new Map([['gone', { type: 'request', sessionId: 'ghost', run: null, model: 'claude-opus-5-5', tokens: {}, usd: 0.5, pending: false }]]); const ow = m.owners(files, lg); const f = (run) => m.assembleRun({ run, project: 'p', files: files.filter(x => x.parsed.costStates.some(c => c.startTime === run)), agents: [], owners: ow }).keys.some(k => k.key === 'gone'); out(f($RA))")"
check_eq "assembleRun: session tokens exclude agents" '["claude-opus-5-5"]' "$(js "$PRE out(Object.keys(asm($RA).session.tokens))")"
check "owners and assembleRun: 300k lines do not throw" js "$PRE const big = { sessionId: 'big', name: 'big', mtime: 1, parsed: { requests: [], prompts: [], costStates: [{ startTime: 1, totalCostUSD: 1 }], lines: Array.from({ length: 3e5 }, (_, i) => ({ uuid: 'x' + i, ts: i })), routing: null, lastType: 'cost-state' } }; m.owners([big], new Map()); m.assembleRun({ run: 1, project: 'p', files: [big], agents: [], owners: new Map() })"
check_eq "assembleRun: empty files" '[null,[],[]]' "$(js "$PRE const r = m.assembleRun({ run: 1, project: 'p', files: [], agents, owners: own }); out([r.session, r.agents, r.keys])")"

ROOT="$FX/projects"
IX="const root = process.env.FX + '/projects'; const log = process.env.LOG; const rl = () => m.readLog(log); const lines = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);"
cp -r "$FX" "$TMP/fx1"; LOG="$TMP/ix1.jsonl"
jx() { LOG="$LOG" FX="${FXD:-$FX}" js "$IX $1"; }
check_eq "walk: main files with agents; missing meta is null" '["-other/o1,-proj-a/s-a,-proj-a/s-b,-proj-a/s-c,-proj-a/s-d,-proj-a/s-live,-proj-a/s-old,-proj-a/s-x,-proj-a-wt/w1",true,null]' "$(js "const w = m.walk(process.env.FX + '/projects'); const a = w.find(f => f.sessionId === 's-a'); out([w.map(f => f.project + '/' + f.sessionId).join(), w.every(f => f.name === f.sessionId + '.jsonl'), a.agents.find(g => g.agentId === 'z').meta])")"
FXD="$TMP/fx1"; FXP="$FXD"
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
check_eq "index: fresh log has mode 600" 600 "$(node -e 'console.log((require("fs").statSync(process.argv[1]).mode & 0o777).toString(8))' "$LOG")"
N1=$(wc -l <"$LOG")
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
check "index: second run writes no rows" [ "$(wc -l <"$LOG")" = "$N1" ]
check_eq "index: live file stage 1" '[1,true,false]' "$(jx "const s = rl().sessions.get('-proj-a/file:s-live'); out([s.prompts, Math.abs(s.mainUsd - 0.002) < 1e-9, [...rl().ids.keys()].some(k => k === 'p9')])")"
check_eq "index: unassigned keys written with run null" '[null,false]' "$(jx "const k = rl().ids.get('m-x'); out([k.run, k.pending === true])")"
# append to s-b
printf '%s\n' '{"type":"user","uuid":"p5","timestamp":"2026-11-12T11:20:00.000Z","message":{"role":"user","content":"more"},"turnOrigin":"human"}' >>"$TMP/fx1/projects/-proj-a/s-b.jsonl"
N1=$(wc -l <"$LOG")
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
check_eq "index: appended line in s-b writes one session row" '[["session",1794474000000]]' "$(tail -n +$((N1+1)) "$LOG" | node -e "const r = require('fs').readFileSync(0, 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter(x => x.kind !== 'ids'); console.log(JSON.stringify(r.map(x => [x.kind, x.run])))")"
printf '%s\n' '{"type":"assistant","uuid":"ux2","timestamp":"2026-11-12T10:30:00.000Z","message":{"id":"mx2","model":"claude-opus-5-5","usage":{"output_tokens":5}}}' >>"$TMP/fx1/projects/-proj-a/s-a/subagents/agent-x.jsonl"
N1=$(wc -l <"$LOG")
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
check_eq "index: agent change re-assembles the parent run" '[["agent","x"],["session",1794474000000]]' "$(tail -n +$((N1+1)) "$LOG" | node -e "const r = require('fs').readFileSync(0, 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter(x => x.kind !== 'ids'); console.log(JSON.stringify(r.map(x => [x.kind, x.kind === 'agent' ? x.id : x.run])))")"
# live file stage 2
printf '%s\n' '{"type":"user","uuid":"p10","timestamp":"2026-11-12T10:50:00.000Z","message":{"role":"user","content":"live 2"},"turnOrigin":"human"}' '{"type":"assistant","uuid":"u-m10","timestamp":"2026-11-12T10:51:00.000Z","message":{"id":"m10","model":"claude-opus-5-5","usage":{"output_tokens":50}}}' '{"type":"cost-state","sessionId":"s-live","startTime":1794480300000,"totalCostUSD":0.5,"totalAPIDuration":1000,"totalDuration":2000,"modelUsage":{}}' >>"$TMP/fx1/projects/-proj-a/s-live.jsonl"
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
check_eq "index: live file, then its cost-state appears" '[false,2,true]' "$(jx "const r = rl(); const s = r.sessions.get('-proj-a/1794480300000'); out([r.sessions.has('-proj-a/file:s-live'), s.prompts, Math.abs(s.mainUsd - 0.003) < 1e-9])")"
# deleted owner
cp -r "$FX" "$TMP/fx2"; LOG="$TMP/ix2.jsonl"; FXD="$TMP/fx2"
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
B=$(jx "const s = rl().sessions.get('-proj-a/1794474000000'); out([s.mainUsd, s.prompts])")
rm "$TMP/fx2/projects/-proj-a/s-a.jsonl"
printf '%s\n' '{"type":"user","uuid":"p4","timestamp":"2026-11-12T11:10:00.000Z","message":{"role":"user","content":"p4"},"turnOrigin":"human"}' >>"$TMP/fx2/projects/-proj-a/s-b.jsonl"
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
check_eq "index: deleted owner keeps its keys" '[true,1]' "$(jx "const s = rl().sessions.get('-proj-a/1794474000000'); const b = $B; out([Math.abs(s.mainUsd - b[0]) < 1e-9, s.prompts - b[1]])")"
# torn file and bad meta
cp -r "$FX" "$TMP/fx3"; LOG="$TMP/ix3.jsonl"; FXD="$TMP/fx3"
printf '{"type":"assi' >>"$TMP/fx3/projects/-proj-a/s-a.jsonl"; echo '{' >"$TMP/fx3/projects/-proj-a/s-a/subagents/agent-y.meta.json"
check "index: torn file and bad meta exit 0" jx "m.index({ root: process.env.FX + '/projects', log })"
echo '{"experimental":{"steward":true}}' >"$CLAUDE_CONFIG_DIR/claudzilla.json"
check "index: no projects folder" bash -c "node '$SCRIPT' && ! test -e '$CLAUDE_CONFIG_DIR/claudzilla-cost.jsonl'"
mkdir -p "$TMP/my cfg"; cp -r "$FX/projects" "$TMP/my cfg/projects"
echo '{"experimental":{"steward":true}}' >"$TMP/my cfg/claudzilla.json"; CLAUDE_CONFIG_DIR="$TMP/my cfg" node "$SCRIPT"
check "index: CLAUDE_CONFIG_DIR with a space" [ -s "$TMP/my cfg/claudzilla-cost.jsonl" ]
cp -r "$FX" "$TMP/fx5"; FXD="$TMP/fx5"; LOG="$TMP/ix5.jsonl"
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
S5='const ser = () => JSON.stringify([...rl().sessions].sort(), (k, v) => v instanceof Map ? [...v] : v) + JSON.stringify([...rl().agents].sort()) + JSON.stringify([...rl().ids].sort());'
B5=$(jx "$S5 out(ser())")
cat "$LOG" "$LOG" "$LOG" >"$TMP/ix5.3x"; mv "$TMP/ix5.3x" "$LOG"; chmod 644 "$LOG"
jx "m.index({ root: process.env.FX + '/projects', log })" >/dev/null
check "index: a log with 3 versions of every row is rewritten to the live rows" [ "$(wc -l <"$LOG" | tr -d " ")|$(jx "$S5 out(ser())")" = "$(jx "const r = rl(); out(Math.ceil(r.ids.size / 200) + r.agents.size + r.sessions.size)")|$B5" ]
check_eq "index: rewritten log has mode 600" 600 "$(node -e 'console.log((require("fs").statSync(process.argv[1]).mode & 0o777).toString(8))' "$LOG")"
check_eq "index: rewrite leaves no temp file" 0 "$(ls "$TMP" | grep -c '^ix5.jsonl\.')"
check_eq "readLog: ids flattened, later row wins, torn line skipped" '[2,5,2,3]' "$(js "const f = '$TMP/rl.jsonl'; fs.writeFileSync(f, [{kind:'ids',keys:[{key:'m1',usd:1},{key:'m2',usd:5}]},{kind:'ids',keys:[{key:'m1',usd:2}]},{kind:'session',project:'p',run:7,n:1},{kind:'session',project:'p',run:7,n:2},{kind:'session',project:'q',run:7,n:3}].map(x => JSON.stringify(x)).join('\n') + '\n{\"kind\":\"ids\",\"ke'); const r = m.readLog(f); out([r.ids.get('m1').usd, r.ids.get('m2').usd, r.sessions.get('p/7').n, r.sessions.get('q/7').n])" 2>&1 | tail -1)"
mkdir -p "$TMP/par"; cp -r "$FX/projects" "$TMP/par/projects"
echo '{"experimental":{"steward":true}}' >"$TMP/par/claudzilla.json"; for i in 1 2; do CLAUDE_CONFIG_DIR="$TMP/par" node "$SCRIPT" & done; wait
check_eq "index: two parallel runs leave a readable log" true "$(LOG="$TMP/par/claudzilla-cost.jsonl" FX="$FX" js "out(m.readLog(process.env.LOG).sessions.size >= 1)")"

# Report. State: fresh copy, s-d stripped of its cost-state (file run, running), s-live closed (stage 2 lines),
# s-b newest in run 1794474000000 and ending in m3 (running). w1 and o1 end in cost-state (closed).
CFG4="$TMP/cfg4"; mkdir -p "$CFG4"; cp -r "$FX/projects" "$CFG4/projects"; R4="$CFG4/projects/-proj-a"
perl -ni -e 'print unless /"type":"cost-state"/' "$R4/s-d.jsonl"
printf '%s\n' '{"type":"user","uuid":"p10","timestamp":"2026-11-12T10:50:00.000Z","message":{"role":"user","content":"live 2"},"turnOrigin":"human"}' '{"type":"assistant","uuid":"u-m10","timestamp":"2026-11-12T10:51:00.000Z","message":{"id":"m10","model":"claude-opus-5-5","usage":{"output_tokens":50}}}' '{"type":"cost-state","sessionId":"s-live","startTime":1794480300000,"totalCostUSD":0.5,"totalAPIDuration":1000,"totalDuration":2000,"modelUsage":{}}' >>"$R4/s-live.jsonl"
find "$CFG4/projects" -name '*.jsonl' -exec touch -t 202611121000 {} +
touch -t 202611121100 "$R4/s-b.jsonl"
rp() { CLAUDE_CONFIG_DIR="$CFG4" node "$SCRIPT" report "$@"; }
SA=$(rp --session s-a); SOLD=$(rp --session s-old); SC=$(rp --session s-c); SD=$(rp --session s-d); AL=$(rp all --cwd /proj/a)
check "session report: every line fits 80 columns" bash -c 'printf "%s\n" "$1" "$2" | awk "length > 80 { bad = 1 } END { exit bad }"' _ "$SA" "$AL"
check "session report: header fields" bash -c 'for w in "routing on" "prompts 3" API "computed list" "cost-state list" "untracked list" "per prompt list"; do grep -qF -- "$w" <<<"$1" || exit 1; done' _ "$SA"
check "every dollar line says list" bash -c '! { printf "%s\n" "$@" | grep "\\$" | grep -v list | grep -q .; }' _ "$SA" "$SOLD" "$SC" "$SD" "$AL"
check "running label" bash -c 'grep -qF "as of last write" <<<"$1" && ! grep -qF "as of last write" <<<"$2"' _ "$SA" "$SOLD"
check "negative untracked is signed" has "$SC" 'untracked list -$1.02'
check "zero prompts: n/a" bash -c 'grep -qF "per prompt list n/a" <<<"$1" && ! grep -qE "NaN|Infinity" <<<"$1"' _ "$SC"
check "null cost-state prints n/a" bash -c 'grep -qF "cost-state list n/a" <<<"$1" && grep -qF "untracked list n/a" <<<"$1" && ! grep -qE "null|NaN" <<<"$1"' _ "$SD"
check "unpriced rows show a count" has "$SA" "unpriced rows: 1 (unknown model ids)"
check "one line per agent" bash -c '[ "$(grep -c Explore <<<"$1")" = 1 ] && grep Explore <<<"$1" | grep -qF "prompt 1"' _ "$SA"
check "all report: groups and totals" bash -c 'on=$(grep -n "^routing on" <<<"$1" | cut -d: -f1); off=$(grep -n "^routing off" <<<"$1" | cut -d: -f1); t=$(grep -n "^unassigned list" <<<"$1" | cut -d: -f1); [ -n "$on" ] && [ -n "$off" ] && [ "$t" -lt "$on" ]' _ "$AL"
check "all report: running runs left out" has "$AL" "running left out: 2"
check "all report: unassigned total" has "$AL" 'unassigned list $0.50'
check "group with one agent" bash -c 'g=$(grep -A2 "claude-haiku-5-5 / Explore" <<<"$1"); grep -qF "count 1" <<<"$g" && grep median <<<"$g" | awk "{ if (\$3 != \$5 || \$3 != \$7) bad = 1 } END { exit bad }" && [ "$(grep -c median <<<"$g")" = 2 ]' _ "$AL"
check "groups use closed runs only" bash -c '! grep -qF "claude-sonnet-5-5 / Explore" <<<"$1"' _ "$AL"
check "totals per routing state" bash -c 'on=$(sed -n "/^routing on/,/^routing off/p" <<<"$1"); off=$(sed -n "/^routing off/,\$p" <<<"$1"); grep -qF "per prompt" <<<"$on" && grep -qF "agent share" <<<"$off" && grep -qF "sessions 0, prompts 0" <<<"$on" && grep -qF "cost-state list per prompt n/a" <<<"$on"' _ "$AL"
check_eq "null activeMs left out of time percentiles" '"    time: median 1m00s p10 1m00s p90 1m00s"' "$(js "const o = m.formatAll([{project:'p',run:1,routing:true,running:false,prompts:1,costUsd:1,mainUsd:0,agentUsd:0,untrackedUsd:1}], [{project:'p',run:1,model:'a',type:'t',effort:null,usd:1,activeMs:null},{project:'p',run:1,model:'a',type:'t',effort:null,usd:1,activeMs:60000}], 0, {}); out(o.find(l => l.includes('time:')))")"
check_eq "routing on and off totals, exact values" '["sessions 1, prompts 2","cost-state list per prompt $0.50","main chat list per prompt $0.30","agent share 20%, untracked share 20% of cost-state list","sessions 1, prompts 4","cost-state list per prompt $0.75","main chat list per prompt $0.50","agent share 17%, untracked share 17% of cost-state list"]' "$(js "const s = (routing, prompts, costUsd, mainUsd, agentUsd) => ({ project: 'p', run: routing ? 1 : 2, routing, running: false, prompts, costUsd, mainUsd, agentUsd, untrackedUsd: costUsd - mainUsd - agentUsd }); out(m.formatAll([s(true, 2, 1, 0.6, 0.2), s(false, 4, 3, 2, 0.5)], [], 0, {}).slice(1).filter(l => /sessions|per prompt|share/.test(l)).map(l => l.trim()))")"
check_eq "all report: unpriced count per routing block, only when above 0" '["  unpriced rows: 3 (unknown model ids)"]' "$(js "const s = (routing, unpriced) => ({ project: 'p', run: routing ? 1 : 2, routing, running: false, prompts: 1, costUsd: 1, mainUsd: 1, agentUsd: 0, untrackedUsd: 0, unpriced }); const o = m.formatAll([s(true, 2), s(true, 1), s(false, 0)], [], 0).filter(l => l.includes('unpriced')); out(o)")"
check "--session without a value prints usage" bash -c 'o=$(CLAUDE_CONFIG_DIR="$1" node "$2" report --session); rc=$?; [ $rc = 0 ] && [ $(wc -l <<<"$o") -eq 1 ] && grep -qF Usage <<<"$o"' _ "$CFG4" "$SCRIPT"
check "session lookup by any file" has "$(rp --session s-b)" "run 1794474000000"
NOPE=$(rp --session nope); check "unknown session: one line, exit 0" bash -c '[ $(wc -l <<<"$1") -eq 1 ] && grep -qF "No session" <<<"$1"' _ "$NOPE"
check_eq "date range: run start" "No sessions in this range." "$(rp all --until 2026-11-11 --cwd /proj/a)"
EXP=$(CLAUDE_CONFIG_DIR="$CFG4" js "const L = m.readLog(process.env.CLAUDE_CONFIG_DIR + '/claudzilla-cost.jsonl'); const c = (f) => [...L.sessions.values()].filter(s => !s.running && f(s.project)).length; out(c(p => p === '-proj-a' || p === '-proj-a-wt') + ',' + c(() => true))" | tr -d '"')
N() { grep -oE 'sessions [0-9]+' <<<"$1" | cut -d' ' -f2 | paste -sd+ - | bc; }
check "default project by prefix" [ "$(N "$AL"),$(N "$(rp all --project all)")" = "$EXP" ]
check "project prefix excludes other and keeps worktree" [ "$(N "$AL")" -gt "$(N "$(rp all --cwd /proj/a/wt)")" ] && [ "$(N "$AL")" != "$(N "$(rp all --project all)")" ]
mkdir -p "$TMP/cfg-empty"
check "empty config dir" bash -c '[ "$(CLAUDE_CONFIG_DIR="$1" node "$2" report all)" = "No sessions in this range." ]' _ "$TMP/cfg-empty" "$SCRIPT"

SPL="const T0 = 1794600000000; const cs = (sid, st, usd, api) => JSON.stringify({ type: 'cost-state', sessionId: sid, startTime: st, totalCostUSD: usd, totalAPIDuration: api, totalDuration: 1, modelUsage: {} }); const rq = (id, ms) => JSON.stringify({ type: 'assistant', uuid: 'u' + id, timestamp: new Date(T0 + ms).toISOString(), message: { id, model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [], usage: { input_tokens: 1e6 } } }); const mk = (sid, lines) => ({ sessionId: sid, name: sid + '.jsonl', mtime: 1, parsed: m.parseLines(lines.join('\\n')) }); const asmAll = (files) => { m.splitRuns(files); const own = m.owners(files, new Map()); const keys = [...new Set(files.flatMap(f => f.parsed.costStates.map(c => c.run)))]; return keys.map(k => m.assembleRun({ run: k, project: 'p', files: files.filter(f => f.parsed.costStates.some(c => c.run === k)), agents: [], owners: own }).session); };"
check_eq "parallel files sharing a startTime: two runs, no double count" '[["1794600000000:f-1",4,4],["1794600000000:f-2",4.5,4]]' "$(js "$SPL const r = asmAll([mk('f-1', [rq('a', 1000), cs('f-1', T0, 4, 100)]), mk('f-2', [rq('b', 2000), cs('f-2', T0, 4.5, 200)])]); out(r.map(x => [x.run, x.costUsd, x.mainUsd]))")"
check_eq "chain sharing one snapshot stays one run" '[[1794600000000,8,8]]' "$(js "$SPL const r = asmAll([mk('c-1', [rq('a', 1000), cs('c-1', T0, 4, 100)]), mk('c-2', [cs('c-2', T0, 4, 100), rq('b', 2000), cs('c-2', T0, 8, 200)])]); out(r.map(x => [x.run, x.costUsd, x.mainUsd]))")"
check_eq "file without a snapshot joins the lone set" '[[1794600000000,4]]' "$(js "$SPL const r = asmAll([mk('d-1', [rq('a', 1000), cs('d-1', T0, 4, 100)]), mk('d-2', [rq('b', 2000), cs('d-2', T0, 0, 0)])]); out(r.map(x => [x.run, x.costUsd]))")"

PX="$TMP/px"; mkdir -p "$PX/projects/-p"
pl() { local sid=$1 id=$2 ms=$3 usd=$4 api=$5; printf '%s\n' "{\"type\":\"assistant\",\"uuid\":\"u$id\",\"timestamp\":\"2026-11-14T23:50:0$ms.000Z\",\"message\":{\"id\":\"$id\",\"model\":\"claude-opus-5-5\",\"stop_reason\":\"end_turn\",\"content\":[],\"usage\":{\"input_tokens\":1000000}}}" "{\"type\":\"cost-state\",\"sessionId\":\"$sid\",\"startTime\":1794700000000,\"totalCostUSD\":$usd,\"totalAPIDuration\":$api,\"totalDuration\":1,\"modelUsage\":{}}" >"$PX/projects/-p/$sid.jsonl"; }
PXJ() { LOG="$PX/log.jsonl" PXR="$PX/projects" js "const l = m.readLog(process.env.LOG); $1"; }
pl p-1 ra 1 4 100; jx_px() { LOG="$PX/log.jsonl" PXR="$PX/projects" js "m.index({ root: process.env.PXR, log: process.env.LOG })" >/dev/null; }
jx_px
check_eq "index: lone file keeps the numeric run" '["-p/1794700000000"]' "$(PXJ "out([...l.sessions.keys()])")"
pl p-2 rb 2 4.5 200; jx_px
check_eq "index after split: two string runs, old numeric row gone" '["-p/1794700000000:p-1","-p/1794700000000:p-2"]' "$(PXJ "out([...l.sessions.keys()].sort())")"
check_eq "index after split: each run has its own main total" '[[4,4],[4,4.5]]' "$(PXJ "out([...l.sessions.values()].map(s => [s.mainUsd, s.costUsd]).sort())")"
check_eq "index after split: every key on a split run, none twice" '["1794700000000:p-1","1794700000000:p-2"]' "$(PXJ "out([...l.ids.values()].map(k => k.run).sort())")"
PB="$TMP/pb"; mkdir -p "$PB/projects/-p"; PX="$PB"; pl q-1 qa 1 0 0; pl q-2 qb 2 0 0; jx_px
check_eq "group with no snapshot at all stays one run" '["-p/1794700000000"]' "$(PXJ "out([...l.sessions.keys()])")"
P2="$TMP/p2"; mkdir -p "$P2/projects/-p" "$P2/projects/-q"; PX="$P2"
pl q-1 qa 1 4 100; cp "$P2/projects/-p/q-1.jsonl" "$P2/projects/-q/q-9.jsonl"; perl -pi -e 's/"qa"/"qz"/;s/"uqa"/"uqz"/' "$P2/projects/-q/q-9.jsonl"; jx_px
check_eq "index: same startTime in two projects keeps both rows" '["-p/1794700000000","-q/1794700000000"]' "$(PXJ "out([...l.sessions.keys()].sort())")"

IC="$TMP/inc"; mkdir -p "$IC/projects/-p"
ICJ="const d = process.env.ICD + '/projects/-p', log = process.env.ICD + '/cost.log'; const mk = (sid, st, id, usd) => fs.writeFileSync(d + '/' + sid + '.jsonl', [JSON.stringify({ type: 'assistant', uuid: 'u' + id, timestamp: '2026-11-15T00:30:00.000Z', message: { id, model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [], usage: { input_tokens: 1000000 } } }), JSON.stringify({ type: 'cost-state', sessionId: sid, startTime: st, totalCostUSD: usd, totalAPIDuration: 100, totalDuration: 1, modelUsage: {} })].join('\\n') + '\\n'); const idx = () => m.index({ root: process.env.ICD + '/projects', log });"
ICD="$IC" js "$ICJ mk('i-1', 1794700000000, 'a1', 4); mk('i-2', 1794700100000, 'b1', 5); mk('i-3', 1794700100000, 'b2', 5); idx()"
touch -t 202611150100 "$IC/projects/-p/i-2.jsonl"
check_eq "index: unchanged file of another run is not re-read" '[["i-2.jsonl","i-3.jsonl"],2]' "$(ICD="$IC" js "$ICJ const F = (await import('node:fs')).default, real = F.readFileSync; const seen = []; F.readFileSync = (p, ...a) => { seen.push(String(p).split('/').pop()); return real(p, ...a); }; (await import('node:module')).syncBuiltinESMExports(); idx(); out([seen.filter(x => x.startsWith('i-')).sort(), m.readLog(log).sessions.size])")"

# --- gate ---
gate() { local d; d=$(mktemp -d -p "$TMP"); cp -r "$FX/projects" "$d/projects"; [ -n "${1:-}" ] && printf '%s' "$1" > "$d/claudzilla.json"; GOUT=$(CLAUDE_CONFIG_DIR="$d" node "$SCRIPT" </dev/null); GRC=$?; GLOG="$d/claudzilla-cost.jsonl"; GDIR="$d"; }
gate '{"experimental":{"steward":false}}'; check "gate off: no output, no log" [ "$GOUT|$GRC|$(ls "$GLOG" 2>/dev/null)" = "|0|" ]
gate; check "gate on by default: indexes" [ "$GOUT|$(ls "$GLOG" 2>/dev/null)" = "|$GLOG" ]
gate '{"experimental":{"steward":true}}'; check "gate on: indexes" [ "$GOUT|$(ls "$GLOG" 2>/dev/null)" = "|$GLOG" ]
gate '{"experimental":{"steward":"false"}}'; check "gate off needs exact false: string" [ -e "$GLOG" ]
gate '{"experimental":{"steward":0}}'; check "gate off needs exact false: number" [ -e "$GLOG" ]
gate '{"experimental":{"steward":false}}'; CLAUDE_CONFIG_DIR="$GDIR" node "$SCRIPT" report all >/dev/null; check "report ignores the gate" [ -e "$GLOG" ]
gatefit() { gate "$1"; rm -f "$GLOG" "$GDIR/claudzilla-fit.json"; mkdir -p "$GDIR/claudzilla-trace"; printf '%s\n' '{"session":"s1","ts":"1970-01-01T00:00:00.000Z","event":"hud.change","acct":"aaaa1111","data":{"changed":{"5h":"10"}}}' > "$GDIR/claudzilla-trace/s1.hud.jsonl"; CLAUDE_CONFIG_DIR="$GDIR" node "$SCRIPT" </dev/null; }
gatefit '{"experimental":{"steward":false,"bursar":true}}'; check "gate: bursar on, steward off: index and fit written" [ -e "$GLOG" -a -e "$GDIR/claudzilla-fit.json" ]
gatefit '{"experimental":{"steward":false}}'; check "gate: both off: no index, no fit" [ ! -e "$GLOG" -a ! -e "$GDIR/claudzilla-fit.json" ]
check_eq "settings: own entry at index 1, async" '[ undefined, true, true ]' "$(node -p 'const e=require(process.argv[1]).hooks.SessionStart;[e[1].matcher, e[1].hooks[0].command.includes("cost-trace.mjs"), e[1].hooks[0].async]' "$REPO/settings.base.json")"
check_eq "settings: trace entry unchanged" true "$(node -p 'require(process.argv[1]).hooks.SessionStart[0].hooks[0].command.includes("--session-start")' "$REPO/settings.base.json")"

# --- tokens: this session since its last typed prompt ---
TK="$TMP/tk"; mkdir -p "$TK/projects/-p/sid-1/subagents" "$TK/projects/-q"
tkl() { node -e "const [k, h, a, b] = process.argv.slice(1); const ts = '2026-11-12T' + h + ':00.000Z'; console.log(JSON.stringify('pq'.includes(k) ? { type: 'user', uuid: a, timestamp: ts, turnOrigin: 'human', ...(k === 'q' ? { promptSource: 'queued' } : {}), message: { content: b } } : { type: 'assistant', uuid: 'u' + a, timestamp: ts, message: { id: a, model: b, stop_reason: k === 't' ? 'tool_use' : 'end_turn', usage: { input_tokens: 1e6 } } }))" "$@"; }
{ tkl p 10:00 p1 first; tkl r 10:01 a1 "$O"; tkl p 10:10 p2 second; tkl r 10:11 a2 "$O"; tkl r 10:12 a3 claude-sonnet-5-5; tkl p 10:13 p3 '<command-name>/x</command-name>'; } >"$TK/projects/-p/sid-1.jsonl"
{ tkl r 10:05 b1 "$H"; tkl r 10:15 b2 "$H"; tkl r 10:16 b3 claude-foo-1; } >"$TK/projects/-p/sid-1/subagents/agent-q.jsonl"
tk() { CLAUDE_CONFIG_DIR="$TK" CLAUDE_CODE_SESSION_ID="$1" node "$SCRIPT" tokens; }
check_eq "tokens: main and agents per model since the last typed prompt" "$(printf '%s\n' 'since 2026-11-12 10:10 UTC (last prompt)' "main $O 1000000tok list \$4.00" 'main claude-sonnet-5-5 1000000tok list $2.00' "agents claude-foo-1 1000000tok list n/a" "agents $H 1000000tok list \$0.50" 'total list n/a')" "$(tk sid-1)"
cp "$TK/projects/-p/sid-1.jsonl" "$TK/projects/-q/sid-2.jsonl"
check_eq "tokens: no subagents folder, totals priced" 'total list $6.00' "$(tk sid-2 | tail -1)"
{ tkl p 10:00 p1 go; tkl t 10:01 a1 "$O"; tkl q 10:02 p2 queued; tkl r 10:03 a2 "$O"; } >"$TK/projects/-q/sid-3.jsonl"
{ tkl p 10:00 p1 go; tkl r 10:01 a1 "$O"; tkl q 10:02 p2 queued; tkl r 10:03 a2 "$O"; } >"$TK/projects/-q/sid-4.jsonl"
check_eq "tokens: a prompt queued mid-turn keeps the window, one queued after end_turn starts it" "$(printf '%s\n' 'since 2026-11-12 10:00 UTC (last prompt)' "main $O 2000000tok list \$8.00" 'since 2026-11-12 10:02 UTC (last prompt)' "main $O 1000000tok list \$4.00")" "$(for s in sid-3 sid-4; do tk $s | head -2; done)"
{ tkl p 10:00 p1 go; tkl r 10:01 a1 "$O"; tkl p 10:02 p2 next; tkl q 10:03 p3 queued; tkl r 10:04 a2 "$O"; } >"$TK/projects/-q/sid-5.jsonl"
check_eq "tokens: a prompt queued before the turn's first reply keeps the window" 'since 2026-11-12 10:02 UTC (last prompt)' "$(tk sid-5 | head -1)"
check_eq "tokens: unknown session is one line" 'No transcript for session "nope".' "$(tk nope)"
check_eq "tokens: no session id is one line" 'No session id: CLAUDE_CODE_SESSION_ID is not set.' "$(env -u CLAUDE_CODE_SESSION_ID CLAUDE_CONFIG_DIR="$TK" node "$SCRIPT" tokens)"

fit() { js "const s = (n, ts, v, w = '5h') => ({ session: n, window: w, ts, value: v }); const p = (t, usd) => ({ t0: t, t1: t, usd }); const r = m.fitRatios($1); out({ '5h': r['5h'] === null ? null : +r['5h'].toFixed(4), wk: r.wk })"; }
BASE="s('a', 0, 10), s('a', 100, 20), s('a', 200, 32)"
check_eq "fitRatios: base" '{"5h":0.4,"wk":null}' "$(fit "{ steps: [$BASE], spend: [p(150, 4.8)], unknown: [] }")"
check_eq "fitRatios: input order does not matter" '{"5h":0.4,"wk":null}' "$(fit "{ steps: [s('a', 200, 32), s('a', 100, 20), s('a', 0, 10)], spend: [p(150, 4.8)], unknown: [] }")"
check_eq "fitRatios: agent interval counts" '{"5h":0.4,"wk":null}' "$(fit "{ steps: [$BASE], spend: [p(150, 1.8), { t0: 120, t1: 180, usd: 3.0 }], unknown: [] }")"
check_eq "fitRatios: one step from two sessions counts once" '{"5h":0.4,"wk":null}' "$(fit "{ steps: [$BASE, s('b', 0, 10), s('b', 105, 20)], spend: [p(102, 1.0), p(150, 3.8)], unknown: [] }")"
check_eq "fitRatios: reset pair and its spend dropped" '{"5h":0.4,"wk":null}' "$(fit "{ steps: [s('a', 0, 10), s('a', 100, 90), s('a', 200, 5), s('a', 300, 30)], spend: [p(150, 99), p(250, 10)], unknown: [] }")"
check_eq "fitRatios: unknown spend skips the pair" '{"5h":0.4,"wk":null}' "$(fit "{ steps: [$BASE, s('a', 300, 44)], spend: [p(150, 4.8), p(250, 9.6)], unknown: [{ t0: 250, t1: 250 }] }")"
check_eq "fitRatios: under 10 points is null" '{"5h":null,"wk":null}' "$(fit "{ steps: [s('a', 0, 10), s('a', 100, 20), s('a', 200, 29)], spend: [p(150, 4)], unknown: [] }")"
check_eq "fitRatios: no spend is null" '{"5h":null,"wk":null}' "$(fit "{ steps: [$BASE], spend: [], unknown: [] }")"

RF="$TMP/rf"; mkdir -p "$RF/trace"; printf '{"cccc3333":{"5h":0.9,"wk":0.5,"at":1}}' > "$RF/claudzilla-fit.json"
hudrows() { node -e "const [s, a, f, ...r] = process.argv.slice(1); const w = (ts, ch, ac) => JSON.stringify({ session: s, ts: new Date(+ts).toISOString(), event: 'hud.change', ...(ac === '1' ? { acct: a } : ac && ac !== '0' ? { acct: ac } : {}), data: { changed: ch } }); require('fs').writeFileSync(f, r.map((x) => { const [ts, k, v, ac] = x.split(':'); return w(ts, { [k]: v }, ac); }).join('\\n') + '\\n')" "$@"; }
hudrows sA aaaa1111 "$RF/trace/sA.hud.1.jsonl" 0:5h:10:1 100:5h:20:1
hudrows sA aaaa1111 "$RF/trace/sA.hud.jsonl" 125:5h::1 200:5h:32:1
hudrows sB bbbb2222 "$RF/trace/sB.hud.1.jsonl" 0:5h:10:1 100:5h:20:1
hudrows sB bbbb2222 "$RF/trace/sB.hud.jsonl" 200:5h:32:1
hudrows sC x "$RF/trace/sC.hud.jsonl" 0:ctx:5:0
rfit() { js "const ids = new Map([['1', { sessionId: 'sA', type: 'request', ts: 150, usd: 1.8 }], ['2', { sessionId: 'sC', type: 'request', ts: 150, usd: null }], ['3', { sessionId: 'sA', type: 'request', usd: 1 }], ['4', { sessionId: 'sB', type: 'request', ts: 150, usd: 2.4 }], ['5', { sessionId: 'sC', type: 'request', ts: 150, usd: 30 }]$1]); const agents = new Map([['g', { session: 'sA', start: 130, mtime: 170, usd: 3.0 }]]); m.refreshFit({ configDir: '$RF', traceDir: '$RF/trace', ids, agents }); const f = JSON.parse(fs.readFileSync('$RF/claudzilla-fit.json', 'utf8')); out([+f.aaaa1111['5h'].toFixed(4), f.aaaa1111.wk, +f.bbbb2222['5h'].toFixed(4), f.bbbb2222.wk, f.cccc3333['5h'], Object.keys(f).length, fs.readdirSync('$RF').filter((n) => n.endsWith('.tmp')).length])"; }
check_eq "refreshFit: per account, vanished window dropped, API key ignored" '[0.4,null,0.2,null,0.9,3,0]' "$(rfit "")"
check_eq "refreshFit: batch spend skips the pair, old values stay" '[0.4,null,0.2,null,0.9,3,0]' "$(rfit ", ['6', { sessionId: 'sD', type: 'request', ts: 150, usd: 9.6 }]")"
rm -f "$RF"/trace/*
check_eq "refreshFit: empty trace folder keeps the file" '[0.4,null,0.2,null,0.9,3,0]' "$(rfit "")"

rf2() { local d="$TMP/rf2"; rm -rf "$d"; mkdir -p "$d/trace"; "$@"; }
rf2run() { js "const ids = new Map($1); m.refreshFit({ configDir: '$TMP/rf2', traceDir: '$TMP/rf2/trace', ids, agents: new Map(${2:-}) }); const f = JSON.parse(fs.readFileSync('$TMP/rf2/claudzilla-fit.json', 'utf8')); out(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v['5h'] === null ? null : +v['5h'].toFixed(4)])))"; }
rf2 hudrows sA aaaa1111 "$TMP/rf2/trace/sA.hud.jsonl" 0:5h:5:0 100:5h:20:1 200:5h:32:1
check_eq "refreshFit: untagged row before the tag makes no step" '{"aaaa1111":null}' "$(rf2run "[['1', { sessionId: 'sA', type: 'request', ts: 150, usd: 4.8 }]]")"
rf2 hudrows sA aaaa1111 "$TMP/rf2/trace/sA.hud.jsonl" 0:5h:10:1 100:5h:20:1 200:5h:32:1
hudrows sB bbbb2222 "$TMP/rf2/trace/sB.hud.jsonl" 0:5h:10:1 100:5h:20:1 200:5h:32:1
hudrows sM aaaa1111 "$TMP/rf2/trace/sM.hud.jsonl" 50:5h:15:1 120:5h:30:bbbb2222
check_eq "refreshFit: mid-session account switch is unknown spend for both" '{"aaaa1111":null,"bbbb2222":null}' "$(rf2run "[['1', { sessionId: 'sA', type: 'request', ts: 150, usd: 4.8 }], ['2', { sessionId: 'sB', type: 'request', ts: 150, usd: 4.8 }], ['3', { sessionId: 'sM', type: 'request', ts: 150, usd: 50 }]]")"
rf2 hudrows sA aaaa1111 "$TMP/rf2/trace/sA.hud.jsonl" 0:5h:10:1 100:5h:20:1 200:5h:32:1 300:5h:50:1
TOK="usd: null, model: 'claude-opus-5-6', tokens: { input: 0, output: 1e5, cacheRead: 1e6, cacheWrite5m: 2e5, cacheWrite1h: 2e5 }"
check_eq "refreshFit: a request logged without a price is priced from its tokens" '{"aaaa1111":0.32}' "$(rf2run "[['1', { sessionId: 'sA', type: 'request', ts: 150, $TOK }], ['2', { sessionId: 'sA', type: 'request', ts: 250, usd: 4.8 }]]")"
check_eq "refreshFit: an agent logged without a price is priced from its tokens" '{"aaaa1111":0.32}' "$(rf2run "[['2', { sessionId: 'sA', type: 'request', ts: 250, usd: 4.8 }]]" "[['g', { session: 'sA', start: 130, mtime: 170, $TOK }]]")"
check_eq "refreshFit: a request with no known price skips its pair" '{"aaaa1111":0.4}' "$(rf2run "[['1', { sessionId: 'sA', type: 'request', ts: 150, usd: 4.8 }], ['2', { sessionId: 'sA', type: 'request', ts: 250, ${TOK/opus-5-6/foo-1} }]]")"
printf '{"cccc3333":{"5h":0.9,"wk":0.5,"at":1}}' > "$TMP/rf2/claudzilla-fit.json"; chmod 000 "$TMP/rf2/claudzilla-fit.json"
check_eq "refreshFit: unreadable fit file is not overwritten" '["cccc3333"]' "$(js "m.refreshFit({ configDir: '$TMP/rf2', traceDir: '$TMP/rf2/trace', ids: new Map(), agents: new Map() }); fs.chmodSync('$TMP/rf2/claudzilla-fit.json', 0o600); out(Object.keys(JSON.parse(fs.readFileSync('$TMP/rf2/claudzilla-fit.json', 'utf8'))))")"

TX="$TMP/turn.jsonl"; printf '%s\n' \
 '{"type":"assistant","timestamp":"2026-11-12T10:05:00.000Z","message":{"id":"a","model":"claude-opus-5-5","stop_reason":"end_turn","usage":{"input_tokens":1000000}}}' \
 '{"type":"assistant","timestamp":"2026-11-12T11:00:00.000Z","message":{"id":"b","model":"claude-opus-5-5","stop_reason":"end_turn","usage":{"input_tokens":1000000}}}' > "$TX"
check_eq "turnUsd: requests inside [from, to) at Opus 5.5 input price" 4 "$(js "out(m.turnUsd('$TX', Date.parse('2026-11-12T10:00:00Z'), Date.parse('2026-11-12T10:30:00Z')))")"
check_eq "turnUsd: fromByte skips earlier lines" 0 "$(js "out(m.turnUsd('$TX', 0, Date.parse('2026-11-12T12:00:00Z'), $(wc -c < "$TX")))")"
check_eq "turnUsd: unpriced model gives null" '"null"' "$(js "const f = '$TMP/bad.jsonl'; fs.writeFileSync(f, JSON.stringify({type:'assistant',timestamp:'2026-11-12T10:05:00.000Z',message:{id:'x',model:'claude-foo-1',stop_reason:'end_turn',usage:{input_tokens:1}}})+'\n'); out(String(m.turnUsd(f, 0, Date.parse('2026-11-12T12:00:00Z'))))")"
ROWS='[{"first":{"usd":2,"min":10},"actual":{"usd":4,"min":20}},{"first":{"usd":1,"min":5},"actual":{"usd":1,"min":5}},{"first":{"usd":1,"min":5},"actual":{"usd":null,"min":6}}]'
check_eq "estimateLine: medians over usable rows" '"estimates: median actual/estimate $1.5x, time 1.2x over 3 turns"' "$(js "out(m.estimateLine($ROWS))")"
check_eq "estimateLine: no rows gives empty" '""' "$(js "out(m.estimateLine([]))")"
check_eq "tokens: no id says so" 'No session id: CLAUDE_CODE_SESSION_ID is not set.' "$(env -u CLAUDE_CODE_SESSION_ID node "$SCRIPT" tokens)"
mkdir -p "$TMP/tk/projects/-p/sess-1/subagents"; printf '%s\n' \
 '{"type":"assistant","timestamp":"2026-11-12T09:59:00.000Z","message":{"id":"m0","model":"claude-opus-5-5","stop_reason":"end_turn","usage":{"input_tokens":1000000}}}' \
 '{"type":"user","uuid":"u1","timestamp":"2026-11-12T10:00:00.000Z","turnOrigin":"human","message":{"content":"hi"}}' \
 '{"type":"assistant","timestamp":"2026-11-12T10:01:00.000Z","message":{"id":"m1","model":"claude-opus-5-5","stop_reason":"end_turn","usage":{"input_tokens":1000000,"output_tokens":100000}}}' \
 '{"type":"assistant","timestamp":"2026-11-12T10:02:00.000Z","message":{"id":"m2","model":"claude-haiku-5-5","stop_reason":"end_turn","usage":{"input_tokens":1000000}}}' > "$TMP/tk/projects/-p/sess-1.jsonl"
printf '%s\n' '{"type":"assistant","timestamp":"2026-11-12T10:03:00.000Z","message":{"id":"g1","model":"claude-opus-5-5","stop_reason":"end_turn","usage":{"output_tokens":1000000}}}' > "$TMP/tk/projects/-p/sess-1/subagents/agent-a1.jsonl"
EXP='since 2026-11-12 10:00 UTC (last prompt)
main claude-haiku-5-5 1000000tok list $0.50
main claude-opus-5-5 1100000tok list $6.00
agents claude-opus-5-5 1000000tok list $20.00
total list $26.50'
check_eq "tokens: whole output on the fixture, id from argv, env unset" "$EXP" "$(env -u CLAUDE_CODE_SESSION_ID CLAUDE_CONFIG_DIR="$TMP/tk" node "$SCRIPT" tokens sess-1)"
printf '%s\n' '{"first":{"usd":2,"min":10},"actual":{"usd":4,"min":20}}' '{"first":{"usd":1,"min":5},"actual":{"usd":1,"min":5}}' '{"first":{"usd":1,"min":5},"actual":{"usd":null,"min":6}}' null '{}' > "$TMP/tk/claudzilla-estimate.jsonl"
check "report: estimate line appended" has "$(CLAUDE_CONFIG_DIR="$TMP/tk" node "$SCRIPT" report --project all)" 'estimates: median actual/estimate $1.5x, time 1.2x over 3 turns'

AG="$TMP/ag"; mkdir -p "$AG/s/subagents"; : > "$AG/s.jsonl"
printf '%s\n' '{"type":"assistant","timestamp":"2026-11-12T10:05:00.000Z","message":{"id":"o1","model":"claude-opus-5-5","stop_reason":"end_turn","usage":{"input_tokens":1000000}}}' > "$AG/s/subagents/agent-new.jsonl"
cp "$AG/s/subagents/agent-new.jsonl" "$AG/s/subagents/agent-old.jsonl"; touch -t 202611110000 "$AG/s/subagents/agent-old.jsonl"
check_eq "turnUsd: agent file older than the window is skipped, recent one counts" 4 "$(js "out(m.turnUsd('$AG/s.jsonl', Date.parse('2026-11-12T10:00:00Z'), Date.parse('2026-11-12T10:30:00Z')))")"
# usage span reader
U="$TMP/usage"; rm -rf "$U"; mkdir -p "$U/-proj/s1/subagents"
NOW=$(node -e "console.log(Date.UTC(2026,10,12,15,0,0))")
SC="$U" NOW="$NOW" node -e "
const fs = require('fs'), d = process.env.SC + '/-proj', now = +process.env.NOW;
const iso = (ms) => new Date(ms).toISOString(), H = 3600e3, D = 24 * H;
const A = (id, ms, out, extra = {}) => JSON.stringify({ type: 'assistant', timestamp: iso(ms), message: { id, model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { output_tokens: out, ...extra } } });
const w = (f, rows) => fs.writeFileSync(d + '/' + f, rows.join('\n'));
w('s1.jsonl', [JSON.stringify({ type: 'ai-title', aiTitle: 'ai name' }), JSON.stringify({ type: 'custom-title', customTitle: 'mine' }),
  JSON.stringify({ type: 'user', turnOrigin: 'human', uuid: 'u1', timestamp: iso(now - 3 * H), message: { content: 'hi' } }),
  A('a', now - 2 * H, 1e5), A('b', now - H, 1e5), A('old', now - 10 * D, 1e5), A('prev', now - 20 * H, 1e5), '{\"type\":\"assi']);
const ag = (n, meta) => { w('s1/subagents/agent-' + n + '.jsonl', [A('g' + n, now - H, 1e5)]); w('s1/subagents/agent-' + n + '.meta.json', [JSON.stringify(meta)]); };
ag('a1', { agentType: 'Explore' }); ag('a2', {}); ag('a3', { agentType: 'Explore', name: 'scout' });
w('s2.jsonl', [A('x', now - 3 * D, 1e5)]);
const old = new Date(now - 10 * D); fs.utimesSync(d + '/s2.jsonl', old, old);
fs.mkdirSync(d + '/s6/subagents', { recursive: true });
w('s6.jsonl', [A('o6', now - 3 * D, 1e5)]); w('s6/subagents/agent-f1.jsonl', [A('f6', now - H, 1e5)]); w('s6/subagents/agent-f1.meta.json', ['{}']);
fs.utimesSync(d + '/s6.jsonl', old, old);
w('s3.jsonl', [JSON.stringify({ type: 'ai-title', aiTitle: 't' }), A('y', now - H, 1e5)]);
w('s4.jsonl', [A('z', now - H, 1e5)]);
fs.mkdirSync(process.env.SC + '2/-proj', { recursive: true }); fs.writeFileSync(process.env.SC + '2/-proj/s5.jsonl', [A('p', now - 3 * H, 1e5, { cache_read_input_tokens: 1e5 }), JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: iso(now - 2 * H) }), A('q', now - H, 10, { cache_creation_input_tokens: 5e4 })].join('\n'));
"
usage() { node "$SCRIPT" usage --span "$1" --session "$2" --now "$NOW" --root "${UROOT:-$U}"; }
uj() { usage "$1" "$3" | node -e "const o = JSON.parse(require('fs').readFileSync(0, 'utf8')); console.log(JSON.stringify($2))"; }
# opus 5.5 output is $20/M, so 1e5 tokens is $2 per response
check_eq "usage: session span totals, no time filter" '[14,7,"1 turn",7]' "$(uj session '[o.total.usd, o.total.requests, o.total.note, o.sessionRequests]' s1)"
check_eq "usage: week total" '[18,9,"4 sessions"]' "$(uj week '[o.total.usd, o.total.requests, o.total.note]' s1)"
check_eq "usage: today starts at local midnight" '[16,8]' "$(uj today '[o.total.usd, o.total.requests]' s1)"
check_eq "usage: causes add up to total, agents note" '[true,"4 run",4]' "$(uj week '[Math.abs(o.causes.reduce((n, c) => n + c.usd, 0) - o.total.usd) < 1e-9, o.causes.find(c => c.cause === "agents").note, o.agentsRan]' s1)"
check_eq "usage: sessionRequests is the session's, any span" 7 "$(uj week 'o.sessionRequests' s1)"
check_eq "usage: old session file skipped, its fresh agent counts" '[2,1,"unnamed"]' "$(uj week '[o.splits.session.find(r => r.key === "s6").usd, o.splits.agent.filter(r => r.key === "f1").length, o.splits.session.find(r => r.key === "s6").label]' s1)"
check_eq "usage: omitted --root and --now use defaults" '"week"' "$(CLAUDE_CONFIG_DIR="$TMP/dflt" bash -c 'mkdir -p "$CLAUDE_CONFIG_DIR" && ln -sfn "$0" "$CLAUDE_CONFIG_DIR/projects" && node "$1" usage --span week --session s1' "$U" "$SCRIPT" | node -e "console.log(JSON.stringify(JSON.parse(require('fs').readFileSync(0, 'utf8')).span))")"
check_eq "usage: old file is not read" false "$(uj week 'o.splits.session.some(r => r.key === "s2")' s1)"
check_eq "usage: session label custom before ai" '"mine"' "$(uj week 'o.splits.session.find(r => r.key === "s1").label' s1)"
check_eq "usage: ai title fallback, then unnamed" '["t","unnamed"]' "$(uj week '["s3", "s4"].map(k => o.splits.session.find(r => r.key === k).label)' s1)"
check_eq "usage: agent labels" '["Explore","agent","agent","scout"]' "$(uj week 'o.splits.agent.map(r => r.label).sort()' s1)"
check_eq "usage: agent note is the family" '"opus"' "$(uj week 'o.splits.agent[0].note' s1)"
check_eq "usage: day keys" '["2026-11-11","2026-11-12"]' "$(uj week 'o.splits.day.map(r => r.key).sort()' s1)"
check_eq "usage: model split keyed by family" '["opus"]' "$(uj week 'o.splits.model.map(r => r.key)' s1)"
check_eq "usage: compaction cause and note" '"1 time"' "$(UROOT="${U}2" uj session 'o.causes.find(c => c.cause === "compaction").note' s5)"

# cache: a second run reads the cache, a changed file is parsed again
CC="$TMP/ucache"; rm -rf "$CC"; mkdir -p "$CC"
cu() { CLAUDE_CONFIG_DIR="$CC" node "$SCRIPT" usage --span week --session s1 --now "$NOW" --root "$U" | node -e "const o = JSON.parse(require('fs').readFileSync(0, 'utf8')); console.log(JSON.stringify([o.total.usd, o.total.requests, o.splits.session.map(r => r.label).sort()]))"; }
first="$(cu)"
check_eq "usage cache: file written, second run same" "true" "$([ -s "$CC/claudzilla-usage-cache2.json" ] && [ "$first" = "$(cu)" ] && echo true)"
NOW="$NOW" U="$U" node -e "
const fs = require('fs'), f = process.env.U + '/-proj/s4.jsonl';
fs.appendFileSync(f, '\n' + JSON.stringify({ type: 'assistant', timestamp: new Date(+process.env.NOW - 1000).toISOString(), message: { id: 'zz', model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { output_tokens: 1e5 } } }));"
check_eq "usage cache: appended file re-read" "2" "$(echo "[$first]" | node -e "const a = JSON.parse(require('fs').readFileSync(0, 'utf8'))[0]; console.log(JSON.parse(process.argv[1])[0] - a[0])" "$(cu)")"
CS="$TMP/ucache-session"; rm -rf "$CS"; mkdir -p "$CS"
CLAUDE_CONFIG_DIR="$CS" node "$SCRIPT" usage --span session --session s1 --now "$NOW" --root "$U" > /dev/null
check_eq "usage cache: session span writes no cache" "false" "$([ -e "$CS/claudzilla-usage-cache2.json" ] && echo true || echo false)"

# cache: entries of files older than 31 days are dropped on a month run, recent ones stay
CP="$TMP/ucache-prune"; rm -rf "$CP"; mkdir -p "$CP"
cp_run() { CLAUDE_CONFIG_DIR="$CP" node "$SCRIPT" usage --span month --session s1 --now "$NOW" --root "$U"; }
cp_run > /dev/null
CPF="$CP/claudzilla-usage-cache2.json" NOW="$NOW" node -e "
const fs = require('fs'), f = process.env.CPF, c = JSON.parse(fs.readFileSync(f, 'utf8')), D = 864e5, e = { requests: [], compactions: [], title: null, prompts: 0 };
c['/gone'] = { key: '1:' + (+process.env.NOW - 40 * D), ...e }; c['/recent'] = { key: '1:' + (+process.env.NOW - D), ...e };
fs.writeFileSync(f, JSON.stringify(c));"
pruned_before="$(cp_run | md5sum)"
check_eq "usage cache: old entry dropped, recent stays" '[false,true]' "$(node -e "const c = JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')); console.log(JSON.stringify(['/gone' in c, '/recent' in c]))" "$CP/claudzilla-usage-cache2.json")"
check_eq "usage cache: pruning leaves the output unchanged" "true" "$([ "$pruned_before" = "$(cp_run | md5sum)" ] && echo true)"

# cache: a cache_creation split without the 5m key prices the same cold, warm and raw
P="$TMP/usage5m"; rm -rf "$P"; mkdir -p "$P/-proj"; CF="$TMP/ucache5m"; rm -rf "$CF"; mkdir -p "$CF"
P="$P" NOW="$NOW" node -e "
const fs = require('fs'), t = new Date(+process.env.NOW - 3600000).toISOString();
fs.writeFileSync(process.env.P + '/-proj/s9.jsonl', JSON.stringify({ type: 'assistant', timestamp: t, message: { id: 'a9', model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { output_tokens: 10, cache_creation_input_tokens: 5e5, cache_creation: { ephemeral_1h_input_tokens: 1e5 } } } }));"
c5() { CLAUDE_CONFIG_DIR="$CF" node "$SCRIPT" usage --span week --session s9 --now "$NOW" --root "$P"; }
cold5="$(c5)"; warm5="$(c5)"
check_eq "usage cache: absent 5m key, warm output equals cold" "true" "$([ "$cold5" = "$warm5" ] && echo true)"
want5="$(js "out(m.priceOf('claude-opus-5-5', { output_tokens: 10, cache_creation_input_tokens: 5e5, cache_creation: { ephemeral_1h_input_tokens: 1e5 } }))")"
check_eq "usage cache: absent 5m key, total equals raw priceOf" "true" "$(node -e "console.log(JSON.parse(process.argv[1]).total.usd === +process.argv[2])" "$warm5" "$want5")"

# cache: a cache file that is not an object is treated as empty and rewritten
echo null > "$CF/claudzilla-usage-cache2.json"
check_eq "usage cache: null cache file gives uncached output" "true" "$([ "$(c5)" = "$cold5" ] && node -e "console.log(require('fs').readFileSync(process.argv[1], 'utf8')[0] === '{')" "$CF/claudzilla-usage-cache2.json")"

summary cost-trace
