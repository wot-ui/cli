import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { expect, it, onTestFinished } from 'vitest'

it('clones into a private directory for extraction and sync, including failure cleanup', { timeout: 30_000 }, () => {
  const parent = realpathSync(tmpdir())
  const root = mkdtempSync(join(parent, 'open-wot-clone-中文 '))
  onTestFinished(() => {
    if (realpathSync(root) === root)
      rmSync(root, { recursive: true, force: true })
  })
  const source = join(root, 'upstream')
  const temp = join(root, '临时 目录')
  const moduleRoot = join(source, 'src/uni_modules/wot-ui')
  mkdirSync(moduleRoot, { recursive: true })
  mkdirSync(join(source, 'docs/component'), { recursive: true })
  mkdirSync(temp)
  const existing = join(temp, 'open-wot-wot-ui')
  symlinkSync(source, existing, 'junction')
  writeFileSync(join(source, 'docs/component/button.md'), '# Button 按钮\n')

  const env = {
    ...process.env,
    TMPDIR: temp,
    TMP: temp,
    TEMP: temp,
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(root, 'empty.gitconfig'),
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(source).href}.insteadOf`,
    GIT_CONFIG_VALUE_0: 'https://github.com/wot-ui/wot-ui.git',
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: source, env, stdio: 'pipe' })
  git('init', '--template=')
  for (const version of ['2.0.0', '2.0.1']) {
    writeFileSync(join(source, 'package.json'), JSON.stringify({ version }))
    writeFileSync(join(moduleRoot, 'package.json'), JSON.stringify({ name: '@wot-ui/ui', version }))
    git('add', '.')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', version)
    git('tag', `v${version}`)
  }

  const run = (...args: string[]) => execFileSync(process.execPath, [
    createRequire(import.meta.url).resolve('tsx/cli'),
    resolve('scripts/clone.ts'),
    ...args,
  ], { cwd: root, env, stdio: 'pipe' })
  const files = () => readdirSync(join(root, 'data')).sort()
  run('extract', '--expect-version', '2.0.1')
  expect(files()).toEqual(['v2.0.1.json', 'v2.json', 'versions.json'])
  run('sync', '--through-version', '2.0.1')
  expect(files()).toEqual(['v2.0.0.json', 'v2.0.1.json', 'v2.json', 'versions.json'])
  expect(JSON.parse(readFileSync(join(root, 'data/v2.json'), 'utf8')).version).toBe('2.0.1')
  expect(() => run('extract', '--expect-version', '2.0.0')).toThrow(/Expected classic Wot UI 2.0.0/)
  for (const task of ['extract', 'sync']) {
    expect(() => run(task, `--wot-dir=${source}`)).toThrow(/direct extract or sync command/)
    expect(() => run(task, '--wot-dir', source, '--wot-dir', existing)).toThrow(/direct extract or sync command/)
  }
  expect(readdirSync(temp).filter(name => name.startsWith('open-wot-'))).toEqual(['open-wot-wot-ui'])
  expect(realpathSync(existing)).toBe(realpathSync(source))
  expect(git('rev-parse', 'HEAD').toString()).toBe(git('rev-parse', 'v2.0.1').toString())
})
