import type { ComponentMeta, LintIssue, LintReport, UsageEntry, UsageReport, WotLibrary } from '../types'
import { readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { parse } from '@vue/compiler-sfc'
import { listComponents } from '../data/metadata'
import { safeRelative, walkFiles } from './files'

const IMPORT_RE = /from\s+['"]([^'"]*wot[^'"]*)['"]/g
const TAG_RE = /^wd-[a-z0-9-]+$/

function getLineNumber(source: string, index: number): number {
  return source.slice(0, index).split('\n').length
}

type TemplateBlock = NonNullable<ReturnType<typeof parse>['descriptor']['template']>
type TemplateElement = Extract<NonNullable<TemplateBlock['ast']>['children'][number], { tag: string }>

function templateElements(template: TemplateBlock | null): Array<{ tag: string, index: number, node: TemplateElement }> {
  // Vue treats preprocessor templates as raw text. Keep scanning their inline HTML.
  const block = template?.lang && template.lang !== 'html'
    ? parse(`<template>${template.content}</template>`).descriptor.template
    : template
  if (!block?.ast)
    return []
  const pending = [...block.ast.children].reverse()
  const elements = []
  while (pending.length) {
    const node = pending.pop()!
    if (!('tag' in node))
      continue
    for (let i = node.children.length - 1; i >= 0; i--)
      pending.push(node.children[i]!)
    elements.push({ tag: node.tag.toLowerCase(), index: node.loc.start.offset - block.loc.start.offset, node })
  }
  return elements
}

function hasButtonContent(children: TemplateElement['children']): boolean {
  return children.some((child) => {
    if ('tag' in child)
      return hasButtonContent(child.children)
    if (child.type === 2 /* NodeTypes.TEXT */)
      return !!child.content.trim()
    return child.type === 5 /* NodeTypes.INTERPOLATION */
  })
}

function collectImports(scriptContent: string): string[] {
  const imports = new Set<string>()
  for (const match of scriptContent.matchAll(IMPORT_RE)) {
    if (match[1])
      imports.add(match[1])
  }
  return [...imports]
}

function projectFiles(dir: string, library: WotLibrary): string[] {
  if (library === 'ui')
    return walkFiles(dir, ['.vue'])
  return walkFiles(dir, ['.vue', '.uvue'], file => file.endsWith(`${sep}${join('uni_modules', 'wot-ui-x')}`)
    || file.endsWith(`${sep}${join('uni_modules', 'wot-ui')}`))
}

export function analyzeUsage(targetDir: string, version?: string, library: WotLibrary = 'ui'): UsageReport {
  const dir = resolve(targetDir)
  const files = projectFiles(dir, library)
  const knownByTag = new Map(listComponents(version, library).map(component => [component.tag.toLowerCase(), component]))
  const usageMap = new Map<string, UsageEntry>()
  const imports = new Set<string>()

  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const parsed = parse(source, { filename: file })
    const script = [parsed.descriptor.script?.content ?? '', parsed.descriptor.scriptSetup?.content ?? ''].filter(Boolean).join('\n')

    for (const item of collectImports(script))
      imports.add(item)

    for (const { tag } of templateElements(parsed.descriptor.template)) {
      if (!TAG_RE.test(tag))
        continue
      const known = knownByTag.get(tag)
      const key = known?.name ?? tag
      const existing = usageMap.get(key)
      if (existing) {
        existing.count++
        if (!existing.files.includes(safeRelative(dir, file)))
          existing.files.push(safeRelative(dir, file))
        continue
      }

      usageMap.set(key, {
        name: known?.name ?? tag,
        tag,
        count: 1,
        files: [safeRelative(dir, file)],
      })
    }
  }

  return {
    scannedFiles: files.length,
    components: [...usageMap.values()].sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
    imports: [...imports].sort(),
  }
}

export function lintProject(targetDir: string, version?: string, library: WotLibrary = 'ui'): LintReport {
  const dir = resolve(targetDir)
  const files = projectFiles(dir, library)
  const issues: LintIssue[] = []
  const componentIndex = (): Map<string, ComponentMeta> => new Map(listComponents(version, library).map(component => [component.tag.toLowerCase(), component]))
  let knownByTag = library === 'x' ? componentIndex() : undefined

  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const parsed = parse(source, { filename: file })
    const template = parsed.descriptor.template?.content ?? ''
    const offset = library === 'x' ? parsed.descriptor.template?.loc.start.offset ?? 0 : 0

    const elements = templateElements(parsed.descriptor.template)
    for (const match of elements) {
      const tag = match.tag
      if (!TAG_RE.test(tag))
        continue
      knownByTag ??= componentIndex()
      if (!knownByTag.has(tag)) {
        issues.push({
          file: safeRelative(dir, file),
          line: library === 'x' ? getLineNumber(source, offset + (match.index ?? 0)) : getLineNumber(template, match.index ?? 0),
          rule: 'unknown-component',
          severity: 'warning',
          message: `Unknown wot-ui component tag: ${tag}`,
        })
      }
    }

    if (library === 'x')
      continue

    for (const match of elements) {
      if (match.tag !== 'wd-button')
        continue
      const attrs = new Set(match.node.props.map((prop) => {
        if (!('arg' in prop))
          return prop.name
        const arg = prop.arg
        return prop.name === 'bind' && arg && 'isStatic' in arg && arg.isStatic ? arg.content : undefined
      }))
      if (!attrs.has('icon') && !hasButtonContent(match.node.children)) {
        issues.push({
          file: safeRelative(dir, file),
          line: getLineNumber(template, match.index ?? 0),
          rule: 'button-content',
          severity: 'warning',
          message: 'wd-button should include visible text content or an icon attribute.',
        })
      }

      const component = knownByTag?.get('wd-button')
      for (const prop of component?.props ?? []) {
        if (!prop.deprecated)
          continue
        if (!attrs.has(prop.name))
          continue
        issues.push({
          file: safeRelative(dir, file),
          line: getLineNumber(template, match.index ?? 0),
          rule: 'deprecated-prop',
          severity: 'warning',
          message: prop.replacement
            ? `Deprecated prop ${prop.name} detected on wd-button. Use ${prop.replacement} instead.`
            : `Deprecated prop ${prop.name} detected on wd-button.`,
        })
      }
    }
  }

  return {
    scannedFiles: files.length,
    issues,
  }
}
