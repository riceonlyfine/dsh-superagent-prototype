/** Tests for scripts/ticket-cleanup and scripts/gitlab-worktree, against real git repositories in a temporary directory. */
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'

const scripts = join(import.meta.dirname, '..', 'scripts')
let root: string, state: string, work: string, clone: string
const env = (extra: Record<string, string> = {}) => ({ ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
  GITLAB_AGENT_CONFIG: join(root, 'config'), ...extra })
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { env: env(), encoding: 'utf8' }).trim()
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
/** Check project `server` out for ticket `name` with gitlab-worktree, as a worker would, and return the checkout's path. */
const checkout = (name: string) => execFileSync(join(scripts, 'gitlab-worktree'), ['server'],
  { env: env({ DSH_SUPERAGENT_DIR: join(work, name), DSH_SUPERAGENT_NAME: name }), encoding: 'utf8' }).trim()
/** Commit a file in a checkout, and push its branch when `push` is set. */
function commit(path: string, file: string, push: boolean): void {
  writeFileSync(join(path, file), `${file}\n`)
  git(path, 'add', file)
  git(path, 'commit', '-q', '-m', file)
  if (push) git(path, 'push', '-q', 'origin', 'HEAD')
}
/** Store tickets in a fresh orchestrator.sqlite as the service does: one JSON value per row. */
function store(...tickets: { id: string; name: string; ended?: string; directory?: string }[]): void {
  const db = new DatabaseSync(join(state, 'orchestrator.sqlite'))
  db.exec('CREATE TABLE IF NOT EXISTS ticket (id TEXT PRIMARY KEY, value TEXT NOT NULL)')
  const insert = db.prepare('INSERT INTO ticket (id, value) VALUES (?, ?)')
  for (const ticket of tickets) {
    insert.run(ticket.id, JSON.stringify({ id: ticket.id, execution: { name: ticket.name, directory: ticket.directory ?? join(work, ticket.name), assignment: '' },
      ...ticket.ended ? { ended: { at: ticket.ended, by: 'executor', outcome: 'completed' } } : {} }))
  }
  db.close()
}
const cleanup = (...args: string[]) => execFileSync(join(scripts, 'ticket-cleanup'), ['--state-dir', state, ...args], { env: env(), encoding: 'utf8' })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ticket-cleanup-'))
  state = join(root, 'state'); work = join(state, 'work'); clone = join(root, 'src', 'server')
  mkdirSync(work, { recursive: true }); mkdirSync(join(root, 'config'))
  execFileSync('git', ['init', '-q', '--bare', join(root, 'origin.git')], { env: env() })
  const seed = join(root, 'seed')
  execFileSync('git', ['init', '-q', '-b', 'develop', seed], { env: env() })
  writeFileSync(join(seed, '.gitignore'), 'build/\n')
  git(seed, 'add', '.gitignore'); git(seed, 'commit', '-q', '-m', 'init')
  git(seed, 'push', '-q', join(root, 'origin.git'), 'develop')
  execFileSync('git', ['clone', '-q', '-b', 'develop', join(root, 'origin.git'), clone], { env: env() })
  writeFileSync(join(root, 'config', 'repos'), `server group/server ${clone} develop\n`)
})
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

it('removes an old pushed ticket with its build output and local branch, and a resumed ticket continues from the push', () => {
  const path = checkout('fix-a')
  commit(path, 'a.txt', true)
  mkdirSync(join(path, 'build')); writeFileSync(join(path, 'build', 'out.bin'), Buffer.alloc(4096))
  store({ id: 't1', name: 'fix-a', ended: daysAgo(30) })

  expect(cleanup()).toMatch(/would remove .*fix-a \(4\.\d KB\), ticket t1/)
  expect(existsSync(path)).toBe(true)

  const output = cleanup('--delete')
  expect(output).toMatch(/removed .*fix-a/)
  expect(output).toContain('removed 1 ticket directory')
  expect(existsSync(join(work, 'fix-a'))).toBe(false)
  expect(git(clone, 'branch', '--list', 'agent/fix-a')).toBe('')
  expect(git(clone, 'worktree', 'list')).not.toContain('fix-a')

  const again = checkout('fix-a')
  expect(existsSync(join(again, 'a.txt'))).toBe(true)
  expect(git(again, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('agent/fix-a')
})

it('keeps directories that would lose work, and does not touch open or recently ended tickets', () => {
  commit(checkout('dirty'), 'pushed.txt', true)
  writeFileSync(join(work, 'dirty', 'server', 'notes.txt'), 'draft\n')
  commit(checkout('local'), 'local.txt', false)
  checkout('open'); checkout('recent')
  store({ id: 't1', name: 'dirty', ended: daysAgo(30) }, { id: 't2', name: 'local', ended: daysAgo(30) },
    { id: 't3', name: 'open' }, { id: 't4', name: 'recent', ended: daysAgo(3) })

  const output = cleanup('--delete')
  expect(output).toMatch(/kept .*dirty: server: uncommitted or untracked files/)
  expect(output).toMatch(/kept .*local: server: commits that no remote has/)
  expect(output).not.toMatch(/open|recent/)
  expect(output).toContain('removed 0 ticket directories, 0 B; kept 2')
  for (const name of ['dirty', 'local', 'open', 'recent']) expect(existsSync(join(work, name, 'server'))).toBe(true)
  expect(git(clone, 'branch', '--list', 'agent/local')).toContain('agent/local')
})

it('checks out for several tickets at once while the remote moves, one fetch of the clone at a time', async () => {
  // Linux has flock(1); elsewhere stand in with Perl, whose flock on the inherited descriptor stays held after it exits.
  const bin = join(root, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'flock'), `#!/usr/bin/perl
use Fcntl ':flock'; my $fd = $ARGV[-1]; open(my $fh, '>&=', $fd) or die "flock: $!"; flock($fh, LOCK_EX) or die "flock: $!"; exit 0
`, { mode: 0o755 })
  const path = execFileSync('sh', ['-c', 'command -v flock || true'], { encoding: 'utf8' }).trim() ? process.env.PATH! : `${bin}:${process.env.PATH}`
  const seed = join(root, 'seed')
  const run = promisify(execFile)
  for (let round = 0; round < 3; round++) {
    // New commits and branches on the remote give every fetch refs to update, which is where concurrent fetches collide.
    for (let i = 0; i < 3; i++) {
      writeFileSync(join(seed, `r${round}${i}.txt`), 'x\n')
      git(seed, 'add', '.'); git(seed, 'commit', '-q', '-m', `r${round}${i}`)
      git(seed, 'push', '-q', join(root, 'origin.git'), 'develop', `develop:refs/heads/feature-${round}${i}`)
    }
    const names = Array.from({ length: 5 }, (_, i) => `race-${round}-${i}`)
    const runs = [...names.map(name => run(join(scripts, 'gitlab-worktree'), ['server'],
      { env: env({ PATH: path, DSH_SUPERAGENT_DIR: join(work, name), DSH_SUPERAGENT_NAME: name }) })),
    run(join(scripts, 'gitlab-worktree'), ['--fetch-all'], { env: env({ PATH: path }) })]
    await Promise.all(runs)
    for (const name of names) expect(existsSync(join(work, name, 'server', `r${round}2.txt`))).toBe(true)
  }
}, 30_000)

it('refuses a stored directory whose name is not the ticket name, and honours --days', () => {
  const elsewhere = join(root, 'elsewhere')
  mkdirSync(elsewhere)
  checkout('old')
  store({ id: 't1', name: 'fix-b', ended: daysAgo(30), directory: elsewhere }, { id: 't2', name: 'old', ended: daysAgo(10) })

  expect(cleanup('--delete')).toMatch(/kept .*elsewhere: not a ticket directory the service would create/)
  expect(existsSync(elsewhere)).toBe(true)
  expect(existsSync(join(work, 'old'))).toBe(true)
  expect(cleanup('--delete', '--days', '7')).toMatch(/removed .*old/)
  expect(existsSync(join(work, 'old'))).toBe(false)
})
