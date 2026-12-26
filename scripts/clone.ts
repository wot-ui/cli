import { execFileSync } from 'node:child_process'
import { lstatSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const [task, ...args] = process.argv.slice(2)
if (task !== 'extract' && task !== 'sync')
  throw new Error('Expected extract or sync.')
if (args.some(arg => arg === '--wot-dir' || arg.startsWith('--wot-dir=')))
  throw new Error('Use the direct extract or sync command with --wot-dir.')

const tsx = createRequire(import.meta.url).resolve('tsx/cli')
const parent = realpathSync(tmpdir())
const checkout = mkdtempSync(join(parent, 'open-wot-wot-ui-'))
const created = lstatSync(checkout, { bigint: true })
try {
  const flags = task === 'extract' ? ['--depth', '1'] : ['--filter=tree:0', '--no-checkout']
  execFileSync('git', ['clone', ...flags, 'https://github.com/wot-ui/wot-ui.git', checkout], { stdio: 'inherit' })

  const script = fileURLToPath(new URL(`./${task}.ts`, import.meta.url))
  const output = task === 'extract' ? ['--output', 'data/v2.json'] : []
  execFileSync(process.execPath, [tsx, script, '--wot-dir', checkout, ...output, ...args], { stdio: 'inherit' })
}
finally {
  // Never follow a replacement directory or junction during cleanup.
  const current = lstatSync(checkout, { bigint: true, throwIfNoEntry: false })
  if (current?.isDirectory() && current.dev === created.dev && current.ino === created.ino && realpathSync(checkout) === checkout)
    rmSync(checkout, { recursive: true, force: true, maxRetries: 3 })
}
