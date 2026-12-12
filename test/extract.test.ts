import type { MetadataFile } from '../src/types'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { expect, it, onTestFinished } from 'vitest'

function fixture(source = 'uni-app/src') {
  const root = mkdtempSync(join(tmpdir(), 'open-wot-extract-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const docs = join(root, 'docs/component')
  const button = join(root, source, 'uni_modules/wot-ui/components/wd-button')
  mkdirSync(docs, { recursive: true })
  mkdirSync(button, { recursive: true })
  function manifests(version: string, moduleVersion = version) {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ version }))
    writeFileSync(join(button, '../../package.json'), JSON.stringify({ name: '@wot-ui/ui', version: moduleVersion }))
  }
  manifests('2.5.1')
  writeFileSync(join(docs, 'button.md'), '# Button 按钮\n')
  writeFileSync(join(button, 'index.scss'), '// 主类型背景色\n$button-primary-bg: var(--wot-button-primary-bg, $primary-6) !default;\n')

  const output = (name = 'v2') => join(root, `data/${name}.json`)
  const read = (name = 'v2'): MetadataFile => JSON.parse(readFileSync(output(name), 'utf8'))
  const command = ['--import', import.meta.resolve('tsx'), resolve('scripts/extract.ts'), '--wot-dir', root, '--output', output()]
  const extract = (...args: string[]) => execFileSync(process.execPath, [...command, ...args], { stdio: 'pipe', timeout: 10_000 })
  return { manifests, extract, read, output }
}

it.each(['src', 'uni-app/src'])('extracts classic CSS variables from %s', (source) => {
  const { extract, read } = fixture(source)
  extract()
  const metadata = read()
  expect(metadata.components[0].cssVars).toEqual([
    { name: '--wot-button-primary-bg', defaultValue: '$primary-6', description: '主类型背景色' },
  ])
})

it('rejects conflicting module, tag and output versions before writing', { timeout: 30_000 }, () => {
  const { extract, read, manifests, output } = fixture()
  extract()
  const saved = read()
  manifests('2.5.0', '2.5.1')
  expect(() => extract('--force')).toThrow(/Invalid classic Wot UI manifests/)
  manifests('2.5.0')
  for (const args of [['--source-ref', 'refs/tags/v2.5.1'], ['--expect-version', '2.5.1'], ['--output', output('v2.5.1')]])
    expect(() => extract(...args)).toThrow(/Expected classic Wot UI 2.5.1/)
  expect(read()).toEqual(saved)
  expect(read('v2.5.1')).toEqual(saved)
})

it('only rebuilds a truncated snapshot with --force and then reuses its timestamp', { timeout: 30_000 }, () => {
  const { extract, read, output } = fixture()
  extract()
  const saved = read()
  writeFileSync(output('v2.5.1'), '{')
  expect(() => extract()).toThrow(/v2\.5\.1\.json.*--force/)
  expect(readFileSync(output('v2.5.1'), 'utf8')).toBe('{')
  expect(read()).toEqual(saved)
  extract('--force')
  const repaired = read('v2.5.1')
  expect(repaired.components).toEqual(saved.components)
  expect(read()).toEqual(repaired)
  extract('--force')
  expect(read('v2.5.1')).toEqual(repaired)
  expect(read()).toEqual(repaired)
})

it('repairs snapshots idempotently and keeps old or prerelease refs out of the stable alias', { timeout: 30_000 }, () => {
  const { extract, read, manifests, output } = fixture()
  extract()
  const saved = read()
  writeFileSync(output('v2.5.1'), JSON.stringify({ ...saved, components: [] }))
  expect(() => extract()).toThrow(/--force/)
  extract('--force')
  const repaired = read()
  expect(repaired.components).toEqual(saved.components)
  expect(read('v2.5.1')).toEqual(repaired)
  extract('--force')
  expect(read()).toEqual(repaired)
  for (const version of ['2.5.0', '2.6.0-beta.1']) {
    manifests(version)
    extract('--source-ref', `v${version}`, '--force')
    expect(read(`v${version}`).version).toBe(version)
    expect(read()).toEqual(repaired)
    expect(JSON.parse(readFileSync(output('versions'), 'utf8')).v2).toEqual({ 2.5: '2.5.1' })
  }
})
