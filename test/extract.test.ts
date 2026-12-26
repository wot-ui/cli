import type { MetadataFile } from '../src/types'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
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
  return { root, manifests, extract, read, output }
}

const buttonDoc = [
  '# Button 按钮',
  '### 基本用法',
  '```html',
  '<wd-button>',
  '  确定',
  '</wd-button>',
  '```',
  '',
].join('\r\n')

it('extracts classic demos and normalized docs from CRLF Markdown', () => {
  const { root, extract, read } = fixture()
  writeFileSync(join(root, 'docs/component/button.md'), buttonDoc)
  extract()
  const button = read().components[0]
  expect(button.demos).toMatchObject([{ title: '基本用法', code: '<wd-button>\n  确定\n</wd-button>' }])
  expect(button.doc).toBe(buttonDoc.replaceAll('\r\n', '\n'))
})

it('extracts X demos, pages and changelog from a CRLF checkout', { timeout: 15_000 }, () => {
  const { root, extract, read, output } = fixture()
  const moduleRoot = 'uni-app-x/uni_modules/wot-ui-x'
  function write(file: string, contents: string) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents)
  }
  write('docs/x/component/button.md', `demoUrl: /x/demo/index.html#/pages/button/index\r\n${buttonDoc}`)
  write('uni-app-x/docs-demo/pages/button/index.uvue', '<template />\r\n')
  write(`${moduleRoot}/package.json`, '{"name":"@wot-ui/x","version":"2.5.1"}')
  write(`${moduleRoot}/components/wd-button/wd-button.vue`, '<template />')
  write(`${moduleRoot}/styles/theme-schema.json`, '{"tokens":{}}')
  write(`${moduleRoot}/styles/generated/theme-resolver.generated.ts`, '')
  write(`${moduleRoot}/changelog.md`, '## 2.5.1 (2026-01-01)\r\n- 修复按钮\r\n')
  const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'core.hooksPath=.git/hooks', ...args], { stdio: 'pipe' })
  git('init', '--template=')
  git('config', '--local', 'core.autocrlf', 'false')
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--no-gpg-sign', '-m', 'fixture')

  extract('--library', 'x', '--expect-version', '2.5.1', '--output', output('x'))
  const { components, changelog } = read('x')
  expect(components[0].demos).toMatchObject([
    { title: '基本用法', code: '<wd-button>\n  确定\n</wd-button>' },
    { name: 'demo-page', code: '<template />\n' },
  ])
  expect(components[0].doc).not.toContain('\r')
  expect(changelog?.[0].highlights).toEqual(['修复按钮'])
})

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
