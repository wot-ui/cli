import type { ChangelogEntry, ComponentMeta, CssVarMeta, DemoMeta, MetadataFile, VersionsFile } from '../src/types'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, posix } from 'node:path'
import process from 'node:process'
import { rcompare, valid } from 'semver'
import { applyChangePlan } from '../src/application/change-plan'

const moduleRoot = 'uni-app-x/uni_modules/wot-ui-x'
const docsRoot = 'docs/x/component'
const demoRoot = 'uni-app-x/docs-demo'
const versionHeading = /^#{1,2}\s+v?(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?:\s+(?:\S.*)?)?$/gm
const apiHeading = /^#{2,3} (.+?) (?:Attributes|Events|Slots)$/gm

type ParseSections = (markdown: string, names: string[], generic: boolean) => Pick<ComponentMeta, 'props' | 'events' | 'slots' | 'cssVars'>

type TokenValue = string | { ref: string } | { concat: TokenValue[] }
interface ThemeToken {
  value: TokenValue
  modes?: { light?: TokenValue }
}

function readOptional(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return undefined
    throw error
  }
}

function tokenDefault(tokens: Record<string, ThemeToken>, value?: TokenValue, visited: string[] = []): string | undefined {
  if (typeof value === 'string' || !value)
    return value
  if ('ref' in value) {
    if (visited.includes(value.ref))
      return undefined
    const target = tokens[value.ref]
    return tokenDefault(tokens, target?.modes?.light ?? target?.value, [...visited, value.ref])
  }
  const parts = value.concat.map(part => tokenDefault(tokens, part, visited))
  return parts.every(part => part !== undefined) ? parts.join('') : undefined
}

function readTheme(wotDir: string) {
  const styles = join(wotDir, moduleRoot, 'styles')
  const { tokens } = JSON.parse(readFileSync(join(styles, 'theme-schema.json'), 'utf8')) as { tokens: Record<string, ThemeToken> }
  const resolver = readFileSync(join(styles, 'generated/theme-resolver.generated.ts'), 'utf8')
  const keys = new Map([...resolver.matchAll(/tokens\['([\w-]+)'\] = overrides\.(\w+) !== undefined/g)]
    .map(([, token, key]) => [token, key]))
  return (tag: string): CssVarMeta[] => {
    const roles = readOptional(join(wotDir, moduleRoot, 'components', tag, 'theme.generated.ts')) ?? ''
    const ids = [...new Set([...roles.matchAll(/\btoken: '([\w-]+)'/g)].map(([, token]) => token))].sort()
    return ids.flatMap((token) => {
      const key = keys.get(token)
      const definition = tokens[token]
      if (!key || !definition)
        return []
      return [{ name: key, token, defaultValue: tokenDefault(tokens, definition.modes?.light ?? definition.value), description: 'Wot UI X themeVars（浅色默认值）' }]
    })
  }
}

function readDemos(wotDir: string, markdown: string): DemoMeta[] {
  const demos: DemoMeta[] = []
  let title = ''
  let fence: { language: string, lines: string[] } | undefined
  for (const line of markdown.split('\n')) {
    if (fence) {
      if (/^```\s*$/.test(line)) {
        if (title && ['html', 'vue', 'uvue', 'uts', 'ts'].includes(fence.language) && fence.lines.some(Boolean))
          demos.push({ name: `demo-${demos.length + 1}`, title, description: title, code: fence.lines.join('\n').trim() })
        fence = undefined
      }
      else {
        fence.lines.push(line)
      }
      continue
    }
    const start = /^```\s*(\w*)/.exec(line)
    if (start) {
      fence = { language: start[1], lines: [] }
      continue
    }
    const heading = /^#{2,6} (.+)$/.exec(line)
    if (heading)
      title = heading[1].trim()
  }
  const route = /^demoUrl: +['"]?\/x\/demo\/index\.html#\/(pages\/[\w/-]+)['"]?\s*$/m.exec(markdown)?.[1]
  if (route) {
    const source = posix.join(demoRoot, `${route}.uvue`)
    const code = readOptional(join(wotDir, source))?.replaceAll('\r\n', '\n')
    if (code)
      demos.push({ name: 'demo-page', title: '官方演示页', description: source, code })
  }
  return demos
}

function readXChangelog(wotDir: string): ChangelogEntry[] {
  const markdown = readOptional(join(wotDir, moduleRoot, 'changelog.md'))?.replaceAll('\r\n', '\n') ?? ''
  const headings = [...markdown.matchAll(versionHeading)]
  return headings.map((heading, index) => {
    const highlights = markdown.slice(heading.index + heading[0].length, headings[index + 1]?.index)
      .split('\n')
      .filter(line => line.trimStart().startsWith('- '))
      .map(line => line.trimStart().slice(2))
    return { version: heading[1], summary: highlights[0] ?? heading[1], highlights }
  })
}

function componentData(wotDir: string, version: string, parseSections: ParseSections): ComponentMeta[] {
  const docsDir = join(wotDir, docsRoot)
  const tags = new Set(readdirSync(join(wotDir, moduleRoot, 'components')).filter(tag => tag.startsWith('wd-')
    && existsSync(join(wotDir, moduleRoot, 'components', tag, `${tag}.vue`))))
  const documents = new Map<string, { markdown: string, name: string, nameZh: string, generic: boolean }>()
  for (const file of readdirSync(docsDir).filter(file => file.endsWith('.md')).sort()) {
    const id = basename(file, '.md')
    const markdown = readFileSync(join(docsDir, file), 'utf8').replaceAll('\r\n', '\n')
    const [, name = '', nameZh = ''] = /^# (\S+) ([^\n]+)$/m.exec(markdown) ?? []
    const tag = `wd-${id}`
    if (tags.has(tag))
      documents.set(tag, { markdown, name, nameZh, generic: true })
    let grouped = false
    for (const [, label] of markdown.matchAll(apiHeading)) {
      const relatedTag = [...tags].find(item => item.slice(3).replaceAll('-', '') === label.toLowerCase().replace(/[ -]/g, ''))
      if (!relatedTag || relatedTag === tag)
        continue
      grouped = true
      if (!documents.has(relatedTag))
        documents.set(relatedTag, { markdown, name: label.replaceAll(' ', ''), nameZh: '', generic: false })
    }
    if (!tags.has(tag) && !grouped)
      throw new Error(`Wot UI X documentation has no matching component: ${file}`)
  }
  if (!documents.size)
    throw new Error('Wot UI X component documentation is empty.')

  const theme = readTheme(wotDir)
  return [...tags].sort().map((tag) => {
    const doc = documents.get(tag)
    const name = doc?.name || tag.slice(3).split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join('')
    const description = doc?.generic ? /^#[^\n]+\n\s*([^\n]+)/m.exec(doc.markdown)?.[1] ?? '' : ''
    const headings = doc
      ? [...new Set([name, ...[...doc.markdown.matchAll(apiHeading)].map(([, label]) => label).filter(label => label.toLowerCase().replace(/[ -]/g, '') === name.toLowerCase())])]
      : []
    const api = doc ? parseSections(doc.markdown, headings, doc.generic) : { props: [], events: [], slots: [], cssVars: [] }
    return {
      name,
      nameZh: doc?.nameZh ?? '',
      tag,
      category: '未分类',
      description,
      descriptionZh: description,
      since: version,
      doc: doc?.markdown,
      ...api,
      cssVars: [...theme(tag), ...api.cssVars],
      demos: doc ? readDemos(wotDir, doc.markdown) : [],
    }
  })
}

export async function extractX(wotDir: string, outputFile: string, expected: string | undefined, parseSections: ParseSections): Promise<void> {
  if (!expected || valid(expected) !== expected || basename(outputFile) !== 'x.json')
    throw new Error('Wot UI X extraction requires --expect-version <version> and --output <directory>/x.json.')

  const git = (...args: string[]): string => execFileSync('git', ['-C', wotDir, ...args], { encoding: 'utf8' }).trim()
  const inputs = [moduleRoot, docsRoot, demoRoot]
  const revision = git('rev-parse', 'HEAD')
  if (git('status', '--porcelain', '--untracked-files=all', '--', ...inputs))
    throw new Error('Wot UI X extraction requires a clean checkout of the X source, docs and demos.')

  const pkg = JSON.parse(readFileSync(join(wotDir, moduleRoot, 'package.json'), 'utf8')) as { name?: string, version?: string }
  if (pkg.name !== '@wot-ui/x' || pkg.version !== expected)
    throw new Error(`Wot UI X manifest does not match the requested release ${expected}: ${pkg.name}@${pkg.version}`)
  const metadata: MetadataFile = {
    version: expected,
    generatedAt: git('show', '-s', '--format=%cI', revision),
    source: { revision, docs: docsRoot },
    components: componentData(wotDir, expected, parseSections),
    changelog: readXChangelog(wotDir),
  }

  const allowedRoot = dirname(outputFile)
  const snapshotPath = join(allowedRoot, `x-${expected}.json`)
  const versionsPath = join(allowedRoot, 'versions.json')
  const previousIndex = readOptional(versionsPath)
  const versions = (previousIndex ? JSON.parse(previousIndex) : {}) as VersionsFile
  const index = { ...versions.x, [expected]: expected }
  if (!expected.includes('-')) {
    const minor = expected.split('.').slice(0, 2).join('.')
    const current = index[minor]
    if (!current || rcompare(expected, current) < 0)
      index[minor] = expected
  }
  const latest = [...new Set(Object.values(index))].filter(version => valid(version) && !version.includes('-')).sort(rcompare)[0]
  const snapshot = `${JSON.stringify(metadata, null, 2)}\n`
  const changes = [{ path: snapshotPath, before: readOptional(snapshotPath), after: snapshot }]
  if (latest === expected)
    changes.push({ path: outputFile, before: readOptional(outputFile), after: snapshot })
  changes.push({ path: versionsPath, before: previousIndex, after: `${JSON.stringify({ ...versions, x: index }, null, 2)}\n` })
  const result = await applyChangePlan({
    id: `wot-ui-x-${expected}`,
    summary: 'Update Wot UI X offline data',
    requiresConfirmation: false,
    warnings: [],
    changes: changes.filter(change => change.before !== change.after)
      .map(change => ({ ...change, allowedRoot, type: 'write-file', reason: 'Update Wot UI X offline snapshot' })),
  })
  process.stdout.write(`[extract] Wot UI X ${expected} (${revision}): ${metadata.components.length} components, ${result.applied.length} files changed\n`)
}
