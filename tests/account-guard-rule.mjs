// Every git or gh command that can write names its repository by full path and its account (claude/hooks/account-guard/command-check.py, run by guard.sh). Owner's rules of
// 2026-11-23, 2026-12-03 (read-only git passes) and 2026-12-07 (gh, merges, protected pushes).
// Throwaway repositories and a throwaway identity table. Run: node tests/account-guard-rule.mjs

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const REPO = join(import.meta.dirname, '..')
const CHECK = join(REPO, 'claude', 'hooks', 'account-guard', 'command-check.py')
const GUARD = join(REPO, 'claude', 'hooks', 'account-guard', 'guard.sh')
const scratch = mkdtempSync(join(tmpdir(), 'account-guard-rule-'))
const table = join(scratch, 'identities')
writeFileSync(table, '# env prefix email login\nwork github.com/acme work@example.test work-login\npersonal github.com/me me@example.test MeLogin\n')

function repo(name, remote) {
  const path = join(scratch, name)
  mkdirSync(path)
  spawnSync('git', ['-C', path, 'init', '-q'])
  if (remote) spawnSync('git', ['-C', path, 'remote', 'add', 'origin', remote])
  return path
}
const personal = repo('personal', 'https://github.com/me/tool.git')
const work = repo('work', 'git@github.com:acme/app.git')
const local = repo('local')

function check(command, tool = 'Bash', projectDir = '', identities = table) {
  const input = JSON.stringify({ tool_name: tool, tool_input: { command }, cwd: scratch })
  const env = { ...process.env, CLAUDZILLA_GIT_IDENTITIES: identities, CLAUDE_PROJECT_DIR: projectDir }
  const run = spawnSync('python3', ['-I', CHECK], { input, encoding: 'utf8', env })
  return { status: run.status, stderr: run.stderr }
}
const me = '-c user.name=MeLogin -c user.email=me@example.test'
const them = '-c user.name=work-login -c user.email=work@example.test'

// Passes: path and the repository's own account, plain, through rtk, chained, in $(...), with other -c settings.
for (const command of [
  `git -C ${personal} ${me} status`,
  `rtk git -C ${personal} ${me} log --oneline -1`,
  `rtk proxy git -C ${work} ${them} diff`,
  `cd ${personal} && git -C ${work} ${them} status && echo done`,
  `echo "$(git -C ${personal} ${me} rev-parse HEAD)"`,
  `git -C ${personal} -c core.pager=cat ${me} show`,
  `git -C ${local} ${me} status`,
  `git -C ${local} ${them} status`,
  `grep -n "git status" notes.md`,
  `echo 'not a call: && git status'`,
  `bun scripts/run.ts`,
  `python3 - <<'EOF'\nprint("git status && git log")\ngit status\nEOF`,
  `cat > notes.md <<EOF\nwrite git status here\nEOF`,
  `git -C ${personal} ${me} commit -m "keeps its $(...) parts, which run.\ngit is named here"`,
  // Read-only calls need no path or account: they cannot commit or act as an account.
  'git status',
  'rtk git log --oneline -3',
  `git -C relative/path diff`,
  `echo "$(git rev-parse HEAD)"`,
  'git --version',
  'git branch --show-current',
  "git branch --list 'feature/*'",
  'git branch -a -v',
  'git branch --merged develop',
  'git tag -l',
  'git remote -v',
  'git remote get-url origin',
  'git config --get user.email',
  'git config user.email',
  'git stash list',
  'git worktree list',
  'git reflog -5',
  'git fetch upstream release/1.11',
]) assert.equal(check(command).status, 0, `passes: ${command}\n${check(command).stderr}`)

// Refused, each with its reason; the suggestion carries the repository's own account and keeps the rest.
const refusals = [
  ['git commit -m x', /full path/],
  [`git -C relative/path ${me} commit -m x`, /full path/],
  [`git -C ${scratch}/none ${me} commit -m x`, /does not exist/],
  [`git -C ${personal} commit -m x`, /does not act as MeLogin <me@example.test>/],
  [`git -C ${personal} ${them} commit -m x`, /does not act as MeLogin/],
  [`git -C ${work} ${me} push`, /work-login <work@example.test>, the work account/],
  [`git -C ${local} -c user.name=x -c user.email=x@example.test commit -m x`, /does not state an account/],
  [`echo ok && git -C ${personal} ${me} status; git add .`, /full path/],
  [`FOO=1 rtk git -C ${personal} commit -m x`, /does not act as/],
  [`sudo git -C ${personal} commit -m x`, /does not act as/],
  [`/usr/bin/git -C ${personal} commit -m x`, /does not act as/],
  [`echo "$(git stash)"`, /full path/],
  [`ls\ngit add .`, /full path/],
  [`cat > f <<'EOF'\ndata\nEOF\ngit add .`, /full path/],
  [`cat > f <<EOF\nhead is $(git commit -m x)\nEOF`, /full path/],
  // Anything that writes stays checked, including the writing forms of the listing commands.
  ['git branch feature/new', /full path/],
  ['git branch -D old', /full path/],
  ["git branch --list -D 'old*'", /full path/],
  ['git tag v1.0.0', /full path/],
  ['git tag -l -d v1', /full path/],
  ['git config user.email a@example.test', /full path/],
  ['git config --unset user.email', /full path/],
  ['git remote add up https://example.test/r.git', /full path/],
  ['git stash pop', /full path/],
  ['git checkout main', /full path/],
  ['git reflog expire --all', /full path/],
]
for (const [command, reason] of refusals) {
  const run = check(command)
  assert.equal(run.status, 2, `refused: ${command}`)
  assert.match(run.stderr, reason, command)
}
const suggested = check(`git -C ${personal} -c core.pager=cat ${them} commit -m 'a b'`).stderr
assert.match(suggested, new RegExp(`write it as: git -C ${personal} -c user.name=MeLogin -c user.email=me@example.test -c core.pager=cat commit -m 'a b'`))

// A folder with no remote (a clean room) is hinted the session repository's account, not the table's first row.
for (const [project, login] of [[personal, 'MeLogin'], [work, 'work-login']]) {
  const hint = check(`git -C ${local} commit -m x`, 'Bash', project).stderr
  assert.match(hint, new RegExp(`write it as: git -C ${local} -c user.name=${login} `), `project ${project}: ${hint}`)
}
// When nothing names an account, no account is suggested: the first row would be a guess, possibly a client's.
const unnamed = check(`git -C ${local} commit -m x`, 'Bash', '')
assert.equal(unnamed.status, 2, `refused with no account named: ${unnamed.stderr}`)
assert.doesNotMatch(unnamed.stderr, /write it as|user\.name=[^<]/, `no account guessed: ${unnamed.stderr}`)

// Through guard.sh, as Claude Code runs it: a refusal there is a refusal of the call; Write and Edit pass.
const guarded = (command, tool = 'Bash', identities = table, extraEnv = {}) => spawnSync('bash', [GUARD], {
  input: JSON.stringify({ tool_name: tool, tool_input: { command, content: command }, cwd: scratch }),
  encoding: 'utf8', env: { ...process.env, CLAUDZILLA_GIT_IDENTITIES: identities, ...extraEnv },
})
assert.equal(guarded('git add .').status, 2)
assert.equal(guarded('git status').status, 0, 'read-only passes through the guard too')
assert.equal(guarded(`git -C ${personal} ${me} add .`).status, 0)
assert.equal(guarded('git status', 'Write').status, 0, 'a file that mentions git is not a git call')

// With no identity table the machine never set the guard up: nothing is refused, for other claudzilla users.
const none = join(scratch, 'no-table')
assert.equal(check('git commit -m x', 'Bash', '', none).status, 0, 'no table: the check passes')
assert.equal(guarded('gh pr view 5', 'Bash', none).status, 0, 'no table: the guard passes')

// A push to a branch the owner merges into is refused, named or as the current branch; a feature push passes.
const onMain = join(scratch, 'on-main')
spawnSync('git', ['init', '-q', '-b', 'main', onMain])
spawnSync('git', ['-C', onMain, 'remote', 'add', 'origin', 'https://github.com/me/tool.git'])
const onFeature = join(scratch, 'on-feature')
spawnSync('git', ['init', '-q', '-b', 'feature/x', onFeature])
spawnSync('git', ['-C', onFeature, 'remote', 'add', 'origin', 'https://github.com/me/tool.git'])
for (const command of [`git -C ${onFeature} ${me} push origin feature/x`, `git -C ${onFeature} ${me} push`,
  `git -C ${onFeature} ${me} push -u origin HEAD`, `git -C ${onMain} ${me} push origin --delete feature/x`])
  assert.equal(check(command).status, 0, `passes: ${command}\n${check(command).stderr}`)
for (const command of [`git -C ${onFeature} ${me} push origin main`, `git -C ${onFeature} ${me} push origin HEAD:develop`,
  `git -C ${onFeature} ${me} push origin +feature/x:refs/heads/test`, `git -C ${onMain} ${me} push`,
  `git -C ${onMain} ${me} push origin HEAD`, `git -C ${onFeature} ${me} push --all origin`]) {
  const run = check(command)
  assert.equal(run.status, 2, `refused: ${command}`)
  assert.match(run.stderr, /the owner merges/, command)
}

// gh: every call that can write names its repository (-R owner/repo, or an api path repos/owner/repo) and its account
// (GH_TOKEN from gh auth token --user <the table's login>); a read needs neither. Nothing here runs gh: only the text
// is checked.
const tokenMe = 'GH_TOKEN="$(gh auth token --user MeLogin)"'
const tokenThem = 'GH_TOKEN="$(gh auth token --user work-login)"'
for (const command of [
  `${tokenMe} gh pr view 5 -R me/tool`,
  `${tokenMe} gh pr create --repo me/tool --base develop --title t --body b`,
  `GH_TOKEN=$(gh auth token -u work-login) gh run list --repo=acme/app`,
  `cd /tmp && ${tokenThem} rtk gh pr list -R acme/app`,
  `${tokenMe} gh api repos/me/tool/pulls --jq length`,
  `${tokenMe} gh api /repos/me/tool/actions/runs`,
  `${tokenMe} gh repo view me/tool --json name`,
  `${tokenThem} gh api users/work-login/events`,
  `export GH_TOKEN=$(gh auth token --user MeLogin); gh pr view 5 -R me/tool`,
  `${tokenMe} gh pr view 5 -R github.com/me/tool`,
  'gh auth status',
  'gh auth token --user MeLogin',
  'gh --version',
  `echo "gh pr merge is the owner's" && grep -n "gh pr view" notes.md`,
  // Reads pass bare.
  'gh pr view 5 -R me/tool',
  '/usr/bin/gh pr view 5',
  `cd ${personal} && gh run list`,
  'gh pr checks 5 --watch',
  'gh api repos/me/tool/pulls --jq length',
  'gh api -X GET repos/me/tool/issues -f state=open',
  "gh api graphql -f query='query { viewer { login } }'",
  'gh search prs --author MeLogin',
  'gh repo clone me/tool /tmp/tool',
]) assert.equal(check(command).status, 0, `passes: ${command}\n${check(command).stderr}`)

const ghRefusals = [
  ['gh pr create -R me/tool --title t --body b', /does not name its account/],
  ['/usr/bin/gh issue create -R me/tool --title t', /does not name its account/],
  ['GH_TOKEN=ghp_x gh pr comment 5 -R me/tool --body hi', /does not name its account/],
  ['gh api repos/me/tool/issues -f title=x', /does not name its account/],
  ['gh api --method=POST repos/me/tool/labels', /does not name its account/],
  ["gh api graphql -f query='mutation { addStar(input: {}) { clientMutationId } }'", /does not name its account/],
  [`${tokenMe} gh pr edit 5 --title t`, /does not name its repository/],
  [`cd ${personal} && ${tokenMe} gh run rerun 1`, /does not name its repository/],
  [`${tokenThem} gh pr comment 5 -R me/tool --body hi`, /does not act as MeLogin, the personal account for me/],
  [`${tokenMe} gh issue close 5 -R stranger/x`, /names no account for stranger: ask the user/],
  ['GH_TOKEN="$(gh auth token --user Nobody)" gh api -X POST users/x/events', /not an account in the identity table/],
  // Critical actions are refused whatever account and repository they name: the owner runs them.
  [`${tokenMe} gh pr merge 5 -R me/tool --merge`, /critical action/],
  ['cd /tmp && gh pr merge 5 --auto --squash', /critical action/],
  [`GH_TOKEN=$(gh auth token -u MeLogin) gh pr merge 5 -R me/tool`, /critical action/],
  ['gh auth switch -u MeLogin', /critical action/],
  ['gh auth login --with-token', /critical action/],
  [`${tokenMe} gh api -X PUT repos/me/tool/pulls/5/merge`, /critical action/],
  [`${tokenMe} gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'`, /critical action/],
  [`${tokenMe} gh repo delete me/tool --yes`, /critical action/],
]
for (const [command, reason] of ghRefusals) {
  const run = check(command)
  assert.equal(run.status, 2, `refused: ${command}`)
  assert.match(run.stderr, reason, command)
}
assert.match(check(`${tokenThem} gh pr comment 5 -R me/tool --body hi`).stderr,
  /write it as: GH_TOKEN="\$\(gh auth token --user MeLogin\)" gh pr comment 5 -R me\/tool --body hi/)
assert.match(JSON.parse(guarded(`${tokenMe} gh pr comment 5 -R me/tool --body hi`).stdout).systemMessage, /gh acts as MeLogin on me\/tool/,
  'the guard tells the user which account a gh call acts as')
assert.equal(guarded('gh pr merge 5').status, 2)
assert.equal(guarded('', 'mcp__github__merge_pull_request').status, 2, 'the MCP merge tool is refused too')

// A command the tokenizer cannot parse (an unterminated quote): an unchecked gh write is refused, git and reads pass.
const bench = join(scratch, 'bench-identities')
writeFileSync(bench, 'bench github.com/bench-owner bench-login@example.invalid bench-login\n')
const tick = '\\`code\\`'
const unparsable = check(`gh pr create --base main --title t --body "has ${tick} span`, 'Bash', '', bench)
assert.equal(unparsable.status, 2, 'an unparsable gh write is refused')
assert.match(unparsable.stderr, /Blocked \(gh command\).*--body-file/s)
assert.equal(check(`GH_TOKEN="x" gh pr create --body "${tick}`, 'Bash', '', bench).status, 2, 'after an env assignment too')
assert.equal(check('gh pr create --base main --title t --body "plain"', 'Bash', '', bench).status, 2, 'a parsable one is still refused')
assert.equal(check(`gh pr view 5 --json body -q ".body ${tick}`, 'Bash', '', bench).status, 0, 'an unparsable read-only gh call passes')
assert.equal(check(`git commit -m "has ${tick} span`, 'Bash', '', bench).status, 0, 'an unparsable git-only command passes')
// An unparsable push is refused: the git hooks check its account but never its branch.
for (const command of ['git push origin main && echo "pushed', 'echo hi; FOO=1 timeout 30 git -C /x push origin feat "y', 'echo $(git push origin main "z'])
{
  const run = check(command, 'Bash', '', bench)
  assert.equal(run.status, 2, `refused: ${command}`)
  assert.match(run.stderr, /Blocked \(git command\).*cannot be parsed/s, command)
}
assert.equal(check('git push origin main && echo "pushed', 'Bash', '', none).status, 0, 'no table: an unparsable push passes')
assert.equal(check('git fetch origin "x', 'Bash', '', bench).status, 0, 'an unparsable git call that is not a push passes')
assert.equal(check(`git commit -m "has ${tick} span"`, 'Bash', '', bench).status, 2, 'escaped backticks parse: a bare commit is refused')
assert.equal(check(`gh pr create --body "${tick}`, 'Bash', '', none).status, 0, 'no table: an unparsable gh write passes')
// The exact gh call that got through the guard in a benchmark run, byte for byte.
const benchCall = guarded(readFileSync(join(REPO, 'tests', 'fixtures', 'account-guard', 'bench-pr-create.txt'), 'utf8'), 'Bash', bench)
assert.equal(benchCall.status, 2, 'the benchmark gh pr create is refused')
assert.match(benchCall.stderr, /Blocked \(gh command\)/)

// Rows for the bench table: fake owner and login, so nothing here names a real account.
const benchRepo = repo('bench-repo', 'https://github.com/bench-owner/tool.git')
const benchId = '-c user.name=bench-login -c user.email=bench-login@example.invalid'
const benchToken = 'GH_TOKEN="$(gh auth token --user bench-login)"'
const onBench = (rows, status, reason) => {
  for (const command of rows) {
    const run = check(command, 'Bash', '', bench)
    assert.equal(run.status, status, `status ${status}: ${command}\n${run.stderr}`)
    if (reason) assert.match(run.stderr, reason, command)
  }
}

// Shell keywords and wrapper options do not hide a call.
onBench([
  'if gh pr merge 5 -R bench-owner/r; then :; fi',
  'timeout 30 gh pr merge 5 -R bench-owner/r',
  'env -i gh pr merge 5 -R bench-owner/r',
  'sudo -u x gh pr merge 5 -R bench-owner/r',
  'command -p gh pr merge 5 -R bench-owner/r',
  `if git -C ${benchRepo} ${benchId} push origin main; then echo ok; fi`,
  'while git push origin main; do break; done',
  `time -p git -C ${benchRepo} ${benchId} push origin main`,
  `timeout 1.5m git -C ${benchRepo} ${benchId} push origin main`,
], 2)
onBench([`timeout 30 git -C ${benchRepo} ${benchId} status`], 0)

// A flag before the action does not hide it.
onBench([`${benchToken} gh pr -R bench-owner/r merge 5 --squash`,
  `${benchToken} gh api -X POST graphql -f query='mutation { mergePullRequest(input:{}) { clientMutationId } }'`], 2)
onBench(['gh pr -R bench-owner/r view 5', 'gh pr --repo bench-owner/r view 5'], 0)

// Backticks and $( inside single quotes are text; inside double quotes or bare they still run.
onBench([
  `${benchToken} gh pr create -R bench-owner/r --title t --body 'Run \`git push origin feat\` after review'`,
  `git -C ${benchRepo} ${benchId} commit -m 'docs: explain \`git push\` usage'`,
  "echo '$(git commit -m x)'",
], 0)
onBench(['echo "$(git commit -m x)"'], 2)
// A critical action through gh api is refused even with the right account; a harmless write passes.
onBench([
  `${benchToken} gh api -X DELETE repos/bench-owner/r`,
  `${benchToken} gh api --method=DELETE /repos/bench-owner/r/`,
  `${benchToken} gh api -X PATCH repos/bench-owner/r/git/refs/heads/main -f sha=abc -F force=true`,
  `${benchToken} gh api -X PUT repos/bench-owner/r/contents/a.txt -f message=m -f content=eA== -f branch=main`,
  `${benchToken} gh api repos/bench-owner/r/contents/a.txt --field=branch=develop -f message=m`,
], 2, /critical action/)
onBench([`${benchToken} gh api graphql -F query=@/tmp/q.graphql`, `${benchToken} gh api graphql --input /tmp/q.json`],
  2, /query is in a file/)
onBench([
  `${benchToken} gh api -X DELETE repos/bench-owner/r/issues/comments/5`,
  `${benchToken} gh api -X PATCH repos/bench-owner/r/git/refs/heads/feat -f sha=abc`,
  `${benchToken} gh api -X PUT repos/bench-owner/r/contents/a.txt -f message=m -f content=eA== -f branch=feat`,
  `${benchToken} gh api repos/bench-owner/r/git/refs/heads/main`,
], 0)

// A keyword is a head only at a head: as an argument it hides nothing. The repo is on a branch that is not protected.
const benchFeat = repo('bench-feat', 'https://github.com/bench-owner/tool.git')
spawnSync('git', ['-C', benchFeat, 'checkout', '-q', '-b', 'feat'])
onBench([
  `git -C ${benchFeat} ${benchId} push -o if origin HEAD:main`,
  `git -C ${benchFeat} ${benchId} push -o then origin HEAD:main`,
  `${benchToken} gh api -X POST repos/bench-owner/r/x -f msg=if -f branch=main`,
  `${benchToken} gh api -X POST repos/bench-owner/r/x -f msg if -f branch=main`,
  'if gh pr merge 5 -R bench-owner/r; then :; fi',
  'while git push origin main; do break; done',
], 2)
onBench(['echo if git push origin main', `git -C ${benchFeat} ${benchId} push origin HEAD`], 0)

// A brace group starts a head; an empty query is not inline; ref mutations on a protected branch; -X=V shorthand.
const refMutation = (name, ref) => `${benchToken} gh api graphql -f query='mutation{${name}(input:{refId:"refs/heads/${ref}",oid:"abc"}){ref{name}}}'`
onBench([
  `function f { git push origin main; }`,
  `${benchToken} gh api graphql -f query=\`cat m.graphql\``,
  refMutation('updateRef', 'main'),
  refMutation('deleteRef', 'main'),
  refMutation('createRef', 'develop'),
  `${benchToken} gh api -X=DELETE repos/bench-owner/r`,
  `${benchToken} gh api -X POST repos/bench-owner/r/contents/a -f=branch=main`,
], 2)
onBench([refMutation('updateRef', 'feat')], 0)

// A full api URL and every spelling of a field or --input are read like the short forms.
onBench([
  `${benchToken} gh api -X DELETE https://api.github.com/repos/bench-owner/r`,
  `${benchToken} gh api -X DELETE http://api.github.com/repos/bench-owner/r/`,
  `${benchToken} gh api graphql --input=q.json`,
  `${benchToken} gh api graphql -fquery=@q.graphql`,
  `${benchToken} gh api graphql -f query="$(cat m.graphql)"`,
  `${benchToken} gh api graphql -f 'query=\`cat m.graphql\`'`,
  `${benchToken} gh api -X POST repos/bench-owner/r/contents/a -fbranch=main`,
  `${benchToken} gh api -X POST repos/bench-owner/r/contents/a -Fbranch=main`,
  `${benchToken} gh api -X POST repos/bench-owner/r/contents/a --raw-field=branch=main`,
], 2)
onBench([
  `${benchToken} gh api graphql -f query='{ viewer { login } }'`,
  `${benchToken} gh api repos/bench-owner/r/pulls`,
  `${benchToken} gh api https://api.github.com/repos/bench-owner/r/issues/comments/5 -X DELETE`,
], 0)

// The same wrappers in a command the tokenizer cannot parse.
onBench(['timeout 30 gh pr create -R bench-owner/r --body "x', 'env -i gh pr create -R bench-owner/r --body "x',
  'sudo -u x gh pr create -R bench-owner/r --body "x'], 2, /Blocked \(gh command\).*cannot be parsed/s)

// A checker that crashes does not refuse the call; only its own exit 2 does.
const fakeBin = (name, body) => {
  const dir = join(scratch, name)
  mkdirSync(dir)
  writeFileSync(join(dir, 'python3'), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  return { PATH: `${dir}:${process.env.PATH}` }
}
const crashed = guarded('git status', 'Bash', table, fakeBin('bin-crash', 'exit 1'))
assert.equal(crashed.status, 0, `a crashed checker passes: ${crashed.stderr}`)
assert.match(crashed.stderr, /account-guard: the check failed \(exit 1\), so this command was not checked/)
const refusedByCheck = guarded('git status', 'Bash', table, fakeBin('bin-refuse', 'echo Blocked >&2; exit 2'))
assert.equal(refusedByCheck.status, 2, 'the checker\'s exit 2 still refuses')
assert.match(refusedByCheck.stderr, /Blocked/)
const badTable = join(scratch, 'bad-table')
writeFileSync(badTable, Buffer.from([0x62, 0xff, 0x0a]))
assert.equal(guarded('git status', 'Bash', badTable).status, 0, 'a table with a non-UTF-8 byte does not refuse every call')

rmSync(scratch, { recursive: true, force: true })
console.log('account-guard-rule: all passed')
