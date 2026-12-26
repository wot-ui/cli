import type { ChangelogEntry, ComponentMeta, CssVarMeta, DemoMeta, EventMeta, MetadataFile, PropMeta, SlotMeta, VersionsFile } from '../src/types'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'

import { basename, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { gt, prerelease, valid } from 'semver'
import { applyChangePlan } from '../src/application/change-plan'
import { extractX } from './extract-x'

interface CliArgs {
  wotDir?: string
  output?: string
  library?: string
  expectVersion?: string
  force?: boolean
  sourceRef?: string
}

interface HeadingMatch {
  title: string
  body: string
}

const COMPONENT_MAP: Record<string, string[]> = {
  'table': ['wd-table', 'wd-table-column'],
  'radio': ['wd-radio', 'wd-radio-group'],
  'checkbox': ['wd-checkbox', 'wd-checkbox-group'],
  'collapse': ['wd-collapse', 'wd-collapse-item'],
  'swipe-action': ['wd-swipe-action', 'wd-swipe-action-item'],
  'grid': ['wd-grid', 'wd-grid-item'],
  'tabs': ['wd-tabs', 'wd-tab'],
  'steps': ['wd-steps', 'wd-step'],
  'sidebar': ['wd-sidebar', 'wd-sidebar-item'],
  'index-bar': ['wd-index-bar', 'wd-index-anchor'],
  'form': ['wd-form', 'wd-form-item'],
}

function logStep(icon: string, message: string): void {
  process.stdout.write(`${icon} [extract] ${message}\n`)
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {}
  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index]
    if (current === '--force')
      args.force = true
    else if (current === '--wot-dir')
      args.wotDir = argv[++index]
    else if (current === '--output')
      args.output = argv[++index]
    else if (current === '--library')
      args.library = argv[++index] ?? ''
    else if (current === '--expect-version')
      args.expectVersion = argv[++index] ?? ''
    else if (current === '--source-ref')
      args.sourceRef = argv[++index]
  }
  return args
}

function findSection(markdown: string, heading: string): HeadingMatch | null {
  const sections = markdown.split(/^##\s+/m).slice(1)
  for (const section of sections) {
    const [rawTitle = '', ...rest] = section.split('\n')
    const title = rawTitle.trim()
    if (title === heading || title.endsWith(` ${heading}`)) {
      return {
        title,
        body: rest.join('\n').trim(),
      }
    }
  }
  return null
}

function splitMarkdownRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed
    .split(/(?<!\\)\|/)
    .map(cell => cell.replace(/\\\|/g, '|').trim())
}

function parseMarkdownTable(section: string): string[][] {
  const lines = section.split('\n').map(line => line.trim())
  const tableStart = lines.findIndex(line => line.startsWith('|') && line.endsWith('|'))
  if (tableStart === -1)
    return []

  const tableLines: string[] = []
  for (let index = tableStart; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line.startsWith('|') || !line.endsWith('|'))
      break
    tableLines.push(line)
  }

  if (tableLines.length < 2)
    return []

  return tableLines
    .slice(2)
    .map(splitMarkdownRow)
    .filter(row => row.some(Boolean))
}

function parseProps(section: string): PropMeta[] {
  return parseMarkdownTable(section).map(([name, description, type, defaultValue]) => ({
    name,
    description,
    type: type || 'unknown',
    default: defaultValue || undefined,
  }))
}

function parseEvents(section: string): EventMeta[] {
  return parseMarkdownTable(section).map(([name, description, payload]) => ({
    name,
    description,
    payload: payload || undefined,
  }))
}

function parseSlots(section: string): SlotMeta[] {
  return parseMarkdownTable(section).map(([name, description]) => ({
    name,
    description,
  }))
}

function parseCssVars(section: string): CssVarMeta[] {
  return parseMarkdownTable(section).map(([name, defaultValue, description]) => ({
    name,
    defaultValue: defaultValue || undefined,
    token: undefined,
    description: description || '',
  }))
}

function parseScssVariables(scssContent: string): CssVarMeta[] {
  const variables: CssVarMeta[] = []
  const lines = scssContent.split('\n')
  let pendingDescription = '-'

  for (const rawLine of lines) {
    const line = rawLine.trim()

    if (line.startsWith('//')) {
      pendingDescription = line.replace(/^\/\/\s*/, '').trim() || '-'
      continue
    }

    const varIndex = line.indexOf('var(--wot-')
    if (varIndex === -1)
      continue

    const valueStart = varIndex + 'var(--wot-'.length
    const commaIndex = line.indexOf(',', valueStart)
    const closeIndex = line.lastIndexOf(')')
    if (commaIndex === -1 || closeIndex === -1 || commaIndex >= closeIndex)
      continue

    const cssVarName = line.slice(valueStart, commaIndex).trim()
    const defaultValue = line.slice(commaIndex + 1, closeIndex).replace(/!default\s*$/, '').trim()
    if (!cssVarName || !defaultValue)
      continue

    variables.push({
      name: `--wot-${cssVarName}`,
      defaultValue,
      description: pendingDescription,
    })

    pendingDescription = '-'
  }

  return variables
}

function extractCssVarsFromScss(componentsDir: string, componentDocPath: string): CssVarMeta[] {
  const componentId = basename(componentDocPath, '.md')
  const targetComponents = COMPONENT_MAP[componentId] || [`wd-${componentId}`]
  const variables: CssVarMeta[] = []

  for (const componentName of targetComponents) {
    const scssPath = join(componentsDir, componentName, 'index.scss')
    if (!existsSync(scssPath))
      continue

    const scssContent = readFileSync(scssPath, 'utf8')
    variables.push(...parseScssVariables(scssContent))
  }

  return variables
}

function parseDemos(markdown: string): DemoMeta[] {
  // eslint-disable-next-line regexp/no-super-linear-backtracking
  const demoPattern = /###\s+([^\n]+)[\s\S]*?```(?:html|vue)?\n([\s\S]*?)```/g
  const demos: DemoMeta[] = []
  let demoIndex = 0
  for (const match of markdown.matchAll(demoPattern)) {
    const title = match[1]?.trim()
    const code = match[2]?.trim()
    if (!title || !code)
      continue
    demoIndex += 1
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    demos.push({
      name: slug || `demo-${demoIndex}`,
      title,
      description: title,
      code,
    })
  }
  return demos
}

function extractDescription(markdown: string): string {
  const lines = markdown.split('\n')
  const titleIndex = lines.findIndex(line => line.startsWith('# '))
  for (let index = titleIndex + 1; index < lines.length; index += 1) {
    const line = lines[index]?.trim()
    if (line)
      return line
  }
  return ''
}

function inferTag(filePath: string): string {
  const fileName = basename(filePath, '.md')
  return `wd-${fileName}`
}

function readWotVersion(wotDir: string, componentsDir: string, args: CliArgs, output: string): string {
  const { version } = JSON.parse(readFileSync(join(wotDir, 'package.json'), 'utf8'))
  const pkg = JSON.parse(readFileSync(join(dirname(componentsDir), 'package.json'), 'utf8'))
  if (typeof version !== 'string' || valid(version) !== version || !version.startsWith('2.')
    || pkg.name !== '@wot-ui/ui' || pkg.version !== version) {
    throw new Error(`Invalid classic Wot UI manifests: root ${version}, module ${pkg.name}@${pkg.version}`)
  }
  const ref = args.sourceRef?.replace(/^refs\/tags\//, '')
  const tagVersion = ref && valid(ref) ? ref.replace(/^v/, '') : undefined
  const outputVersion = /^v(\d+\..+)\.json$/.exec(basename(output))?.[1]
  for (const expected of [args.expectVersion, tagVersion, outputVersion]) {
    if (expected !== undefined && version !== expected)
      throw new Error(`Expected classic Wot UI ${expected}, got ${version}`)
  }
  return version
}

function parseComponentMarkdown(filePath: string, componentsDir: string, version: string): ComponentMeta {
  const markdown = readFileSync(filePath, 'utf8').replaceAll('\r\n', '\n')
  const titleLine = markdown.split('\n').find(line => line.startsWith('# '))?.replace(/^#\s+/, '') ?? basename(filePath, '.md')
  const [name, nameZh = ''] = titleLine.split(/\s+/)
  const descriptionZh = extractDescription(markdown)
  const propsSection = findSection(markdown, 'Attributes')
  const eventsSection = findSection(markdown, 'Events')
  const slotsSection = findSection(markdown, 'Slots')
  const cssVarsSection = findSection(markdown, 'CSS 变量')
  const cssVars = extractCssVarsFromScss(componentsDir, filePath)

  return {
    name,
    nameZh,
    tag: inferTag(filePath),
    category: '未分类',
    description: descriptionZh,
    descriptionZh,
    since: version,
    doc: markdown,
    props: parseProps(propsSection?.body ?? ''),
    events: parseEvents(eventsSection?.body ?? ''),
    slots: parseSlots(slotsSection?.body ?? ''),
    cssVars: cssVars.length ? cssVars : parseCssVars(cssVarsSection?.body ?? ''),
    demos: parseDemos(markdown),
  }
}

function parseXSections(markdown: string, names: string[], generic: boolean) {
  const sections = new Map(markdown.split(/^#{2,3} /m).slice(1).map((section) => {
    const [title, ...lines] = section.split('\n')
    return [title.trim(), lines.join('\n')]
  }))
  function section(heading: string): string {
    for (const name of names) {
      const direct = sections.get(`${name} ${heading}`)
      if (direct)
        return direct
    }
    return generic ? sections.get(heading) ?? '' : ''
  }
  return {
    props: parseProps(section('Attributes')),
    events: parseEvents(section('Events')),
    slots: parseSlots(section('Slots')),
    cssVars: parseCssVars(section('CSS 变量')),
  }
}

function parseChangelog(filePath: string): ChangelogEntry[] {
  if (!existsSync(filePath))
    return []

  const markdown = readFileSync(filePath, 'utf8')
  const entries: ChangelogEntry[] = []
  const blocks = markdown.trim().split(/^##\s+/m).filter(Boolean)
  for (const block of blocks) {
    const [header, ...rest] = block.split('\n')
    const body = rest.join('\n')
    const version = header.trim().split(/\s+/)[0]
    const highlights = body.split('\n').filter(line => line.trim().startsWith('- ')).map(line => line.trim().slice(2))
    entries.push({
      version,
      summary: highlights[0] ?? header.trim(),
      highlights,
    })
  }
  return entries
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  if (!args.wotDir || !args.output)
    throw new Error('Usage: tsx scripts/extract.ts --wot-dir <path-to-wot-ui> --output <path-to-v2.json>')

  const wotDir = resolve(args.wotDir)
  const outputFile = resolve(args.output)
  if (args.library === 'x') {
    await extractX(wotDir, outputFile, args.expectVersion, parseXSections)
    return
  }
  if (args.library !== undefined && args.library !== 'ui')
    throw new Error('Invalid --library. Use --library ui or --library x.')
  const docsDir = join(wotDir, 'docs', 'component')
  const changelogPath = join(wotDir, 'docs', 'guide', 'changelog.md')
  const componentsPath = join('src', 'uni_modules', 'wot-ui', 'components')
  const nestedComponentsDir = join(wotDir, 'uni-app', componentsPath)
  const componentsDir = existsSync(nestedComponentsDir) ? nestedComponentsDir : join(wotDir, componentsPath)

  logStep('🚀', `source: ${wotDir}`)
  logStep('📦', `output: ${outputFile}`)

  if (!existsSync(docsDir))
    throw new Error(`Component docs directory not found: ${docsDir}`)

  const componentFiles = readdirSync(docsDir).filter(file => file.endsWith('.md'))
  logStep('📚', `found ${componentFiles.length} component docs in ${docsDir}`)

  const version = readWotVersion(wotDir, componentsDir, args, outputFile)
  logStep('🏷️', `wot-ui version: ${version}`)

  const components = componentFiles
    .map(file => parseComponentMarkdown(join(docsDir, file), componentsDir, version))
    .filter(component => component.name && component.tag)
    .sort((left, right) => left.name.localeCompare(right.name))

  const changelog = parseChangelog(changelogPath)
  logStep('🧩', `parsed ${components.length} components and ${changelog.length} changelog entries`)

  const metadata: MetadataFile = {
    version,
    generatedAt: new Date().toISOString(),
    components,
    changelog,
  }

  const allowedRoot = dirname(outputFile)
  mkdirSync(allowedRoot, { recursive: true })
  const read = (path: string) => existsSync(path) ? readFileSync(path, 'utf8') : undefined
  const serialize = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`
  const snapshotFile = join(allowedRoot, `v${version}.json`)
  const alias = join(allowedRoot, 'v2.json')
  const versionsPath = join(allowedRoot, 'versions.json')
  const previousIndex = read(versionsPath)
  const index: VersionsFile = JSON.parse(previousIndex ?? '{}')
  const previous = read(snapshotFile)
  const current = read(alias)
  const currentVersion = current && JSON.parse(current).version
  const stable = !prerelease(version)
  if (stable) {
    index.v2 ??= {}
    const minor = version.split('.').slice(0, 2).join('.')
    if (!index.v2[minor] || gt(version, index.v2[minor]))
      index.v2[minor] = version
  }

  let snapshot = serialize(metadata)
  if (previous !== undefined) {
    let generatedAt: unknown
    try {
      generatedAt = JSON.parse(previous)?.generatedAt
    }
    catch {
      if (!args.force)
        throw new Error(`Snapshot ${snapshotFile} contains invalid JSON. Use --force to rebuild it.`)
    }
    if (typeof generatedAt === 'string' && serialize({ ...metadata, generatedAt }) === previous)
      snapshot = previous
    else if (!args.force && outputFile !== snapshotFile)
      throw new Error(`Snapshot ${snapshotFile} differs. Use --force to rebuild it.`)
  }
  const changes = [
    { path: snapshotFile, before: previous, after: snapshot },
    { path: versionsPath, before: previousIndex, after: serialize(index) },
  ]
  if (stable && (outputFile === alias || currentVersion === version)
    && ![currentVersion, ...Object.values(index.v2)].some(value => value && gt(value, version))) {
    changes.push({ path: alias, before: current, after: snapshot })
  }
  if (outputFile !== alias && outputFile !== snapshotFile)
    changes.push({ path: outputFile, before: read(outputFile), after: snapshot })
  const result = await applyChangePlan({
    id: `wot-ui-${version}`,
    summary: 'Update classic Wot UI offline data',
    requiresConfirmation: false,
    warnings: [],
    changes: changes.filter(change => change.before !== change.after)
      .map(change => ({ ...change, allowedRoot, type: 'write-file', reason: 'Update classic Wot UI offline snapshot' })),
  })
  logStep('✅', `${result.applied.length} files changed`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
