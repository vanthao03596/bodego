/*
 * pnpm check [web] [storefront] [api] [--all] [--again]
 *
 * Runs GitHub's checks here, with as little work as possible:
 * - only those whose files differ from origin/main, unless their part is named or `--all`,
 * - not again for files that passed in the last day, in any worktree, unless `--again`,
 * - one run at a time on this computer, because each check uses all cores by itself,
 * - quick ones first, and it leaves a part at its first problem.
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const DAY = 24 * 60 * 60 * 1000

// What the checks read. Each list is one search, so that one can leave out what another adds.
const countries = ['api/internal/address/countries.json']
const apiTexts = ['api/internal/text/messages', 'api/project.inlang']
const forStorefront = [
  'src/features/customers/vietnam-units.json',
  'src/features/website',
  'src/lib/url.ts',
  ...apiTexts,
]
const notCode = [':!*.md', ':!.github']
const allOfPanel = ['.', ':!api', ':!storefront', ':!.agents', ':!.claude']
const panel = [[...allOfPanel, ...notCode], countries]
const storefront = [['storefront', ...notCode], countries, forStorefront]
const api = [['api', ...notCode]]
const queries = [['api/db', 'api/dev', 'api/sqlc.yaml', 'api/internal/dbgen', 'api/Makefile']]

// `same`: what the command writes, which has to be committed already.
const parts = {
  web: {
    dir: '.',
    checks: [
      { run: 'pnpm format:check', files: [allOfPanel] },
      { run: 'pnpm lint', files: panel },
      { run: 'pnpm build', files: [...panel, apiTexts], same: 'src/routeTree.gen.ts' },
      { run: 'pnpm test', files: [...panel, apiTexts] },
    ],
  },
  storefront: {
    dir: 'storefront',
    checks: [
      { run: 'pnpm format:check', files: [['storefront']] },
      { run: 'pnpm build', files: storefront, same: 'src/routeTree.gen.ts' },
      { run: 'pnpm lint', files: storefront },
      { run: 'pnpm test', files: storefront },
    ],
  },
  api: {
    dir: 'api',
    checks: [
      { run: 'go mod tidy -diff', files: api },
      { run: 'make generate', files: queries, same: 'internal/dbgen' },
      {
        run: 'go generate ./internal/text',
        files: [['api/internal/text']],
        same: 'internal/text/msg',
      },
      { run: 'make lint', files: api },
      { run: 'make test', files: api },
    ],
  },
}

function git(args, index) {
  const env = index ? { ...process.env, GIT_INDEX_FILE: index } : process.env
  return execFileSync('git', args, { encoding: 'utf8', env, maxBuffer: 2 ** 28 }).trim()
}

/** Waits until no other check runs on this computer. The system frees the port however we end. */
async function takeTurn() {
  for (let waited = 0; ; waited++) {
    const server = createServer()
    const free = await new Promise((done) => {
      server.once('error', () => done(false))
      server.listen(47_311, '127.0.0.1', () => done(true))
    })
    if (free) return server
    if (waited % 60 === 0) console.log('Waiting for another check on this computer to finish…')
    await sleep(1000)
  }
}

/** Lists the files as they are now, committed or not, in an index of our own. */
function takeStock(index) {
  fs.cpSync(git(['rev-parse', '--git-path', 'index']), index, { preserveTimestamps: true })
  git(['add', '--all'], index)
}

/** Where the branch left origin/main. Empty in a repository without one: then all has to be checked. */
function mainCommit() {
  try {
    return execFileSync('git', ['merge-base', 'origin/main', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}

function differs(files, index) {
  return files.some((paths) =>
    git(['diff', '--cached', '--name-only', main, '--', ...paths], index),
  )
}

/** Where a pass is recorded: by what the files contain, so that it counts in every worktree. */
function recordOf(part, { run, files }, index) {
  const contents = files.map((paths) => git(['ls-files', '--stage', '--', ...paths], index))
  const hash = createHash('sha256').update(JSON.stringify([part, run, process.version, contents]))
  return join(records, hash.digest('hex').slice(0, 20))
}

const age = (file) => (fs.existsSync(file) ? Date.now() - fs.statSync(file).mtimeMs : Infinity)

/** The contents of a file, or of every file in a folder. */
function read(path) {
  if (!fs.existsSync(path)) return ''
  if (!fs.statSync(path).isDirectory()) return fs.readFileSync(path, 'utf8')
  return fs
    .readdirSync(path)
    .map((name) => name + read(join(path, name)))
    .join('\n')
}

/** Runs a command, and shows its output only if there is a problem. */
async function run(part, dir, { run: command, same }) {
  const started = Date.now()
  const before = same && read(join(dir, same))
  const log = join(records, `${part}.log`)
  const out = fs.openSync(log, 'w')
  const code = await new Promise((done) => {
    const child = spawn(command, { cwd: dir, shell: true, stdio: ['ignore', out, out] })
    child.on('close', done)
  })
  fs.closeSync(out)

  const changed = code === 0 && same && read(join(dir, same)) !== before
  if (code !== 0) {
    const lines = fs.readFileSync(log, 'utf8').trimEnd().split('\n')
    console.log(lines.slice(-80).join('\n'))
    if (lines.length > 80) console.log(`(the last 80 of ${lines.length} lines; all: ${log})`)
  }
  const passed = code === 0 && !changed
  const seconds = Math.round((Date.now() - started) / 1000)
  console.log(`${passed ? '✓' : '✗'} ${part}: ${command} (${seconds} s)`)
  if (changed) console.log(`  It changed ${join(dir, same)}: commit that too.`)
  return passed
}

/** Whether node_modules has what the lockfile asks for. pnpm keeps a copy of it there. */
function installed(dir) {
  const copy = join(dir, 'node_modules/.pnpm/lock.yaml')
  return fs.existsSync(copy) && read(copy) === read(join(dir, 'pnpm-lock.yaml'))
}

async function check(part, { dir, checks }, wanted, again) {
  let any = false
  for (const step of checks) {
    takeStock(index)
    if (!wanted && !differs(step.files, index)) continue
    any = true
    const record = recordOf(part, step, index)
    if (!again && age(record) < DAY) {
      const minutes = Math.round(age(record) / 60_000)
      console.log(`✓ ${part}: ${step.run} (passed ${minutes} min ago)`)
      continue
    }
    if (step.run.startsWith('pnpm') && !installed(dir)) {
      if (!(await run(part, dir, { run: 'pnpm install --frozen-lockfile' }))) return false
    }
    if (!(await run(part, dir, step))) return false
    fs.writeFileSync(record, '')
  }
  if (!any) console.log(`- ${part}: nothing differs from origin/main`)
  return true
}

const args = process.argv.slice(2)
const names = args.filter((arg) => arg in parts)
const unknown = args.filter((arg) => !(arg in parts) && arg !== '--all' && arg !== '--again')
if (unknown.length > 0) {
  console.error(`Unknown: ${unknown.join(' ')}. Parts: ${Object.keys(parts).join(', ')}.`)
  process.exit(2)
}

process.chdir(git(['rev-parse', '--show-toplevel']))
const main = mainCommit()
const records = resolve(git(['rev-parse', '--git-common-dir']), 'checks')
fs.mkdirSync(records, { recursive: true })

const turn = await takeTurn()
const temporary = fs.mkdtempSync(join(tmpdir(), 'check-'))
const index = join(temporary, 'index')
try {
  for (const file of fs.readdirSync(records)) {
    if (age(join(records, file)) > DAY) fs.rmSync(join(records, file))
  }
  const wanted = names.length > 0 || args.includes('--all') || main === ''
  for (const [name, part] of Object.entries(parts)) {
    if (names.length > 0 && !names.includes(name)) continue
    if (!(await check(name, part, wanted, args.includes('--again')))) process.exitCode = 1
  }
  if (process.exitCode !== 1) console.log('All good.')
} finally {
  fs.rmSync(temporary, { recursive: true })
  turn.close()
}
