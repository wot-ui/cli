import type { Command } from 'commander'
import type { ComponentMeta, CssVarMeta, OutputFormat, QueryOptions } from '../types'
import process from 'node:process'
import { selectProjectLibrary } from '../data/project-library'
import { detectVersion } from '../data/version'
import { writeJson } from '../utils/output'
import { formatLogMessage, writeStderrLine } from '../utils/terminal'

export function addQueryOptions(command: Command): Command {
  return command
    .option('--format <format>', 'output format: text, json, markdown', 'text')
    .option('--version <version>', 'target wot-ui version')
    .option('--library <ui|x>', 'target component library (ui or x)')
}

export function queryFormat(options: Record<string, unknown>): OutputFormat {
  return options.format === 'json' || options.format === 'markdown' ? options.format : 'text'
}

export function normalizeQueryOptions(options: Record<string, unknown>, dir = process.cwd()): QueryOptions {
  const library = selectProjectLibrary(dir, options.library)
  const flagVersion = typeof options.version === 'string' ? options.version : undefined
  const info = detectVersion(flagVersion, dir, library)
  if (info.source === 'fallback') {
    const name = library === 'x' ? 'Wot UI X version' : 'Version'
    writeStderrLine(formatLogMessage('warn', `${name} not detected in project, falling back to ${info.version}`))
  }
  return {
    format: queryFormat(options),
    version: info.version,
    library,
  }
}

export function printError(message: string, format: OutputFormat): void {
  if (format === 'json')
    writeJson({ error: true, message })
  else
    console.error(formatLogMessage('error', message))
}

export function parsePositiveIntegerOption(value: string | undefined, defaultValue: number, optionName: string): number {
  if (value === undefined)
    return defaultValue
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0)
    throw new Error(`Invalid ${optionName} value "${value}". Expected a positive integer.`)
  return parsed
}

export function getComponentLabel(component: ComponentMeta): string {
  return `${component.name} ${component.nameZh}`
}

export function getComponentDescription(component: ComponentMeta): string {
  return component.descriptionZh
}

export function formatCssVars(cssVars: CssVarMeta[]): Array<Record<string, string>> {
  return cssVars.map(cssVar => ({
    name: cssVar.name,
    defaultValue: cssVar.defaultValue ?? cssVar.token ?? '-',
    description: cssVar.description,
  }))
}
