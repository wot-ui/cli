import type { Command } from 'commander'
import { resolve } from 'node:path'
import process from 'node:process'
import { writeJson, writeLine } from '../utils/output'
import { analyzeUsage } from '../utils/scanner'
import { addQueryOptions, normalizeQueryOptions, printError, queryFormat } from './shared'

export function registerUsageCommand(program: Command): void {
  addQueryOptions(program.command('usage').argument('[dir]', 'Project directory', '.').description('Analyze project usage of wot-ui'))
    .action((dir, options) => {
      try {
        const query = normalizeQueryOptions(options, resolve(dir))
        const report = analyzeUsage(resolve(dir), query.version, query.library)
        if (query.format === 'json') {
          writeJson(report)
          return
        }

        const lines = [
          `Scanned files: ${report.scannedFiles}`,
          'Components:',
          ...report.components.map(component => `- ${component.name} (${component.tag}): ${component.count} in ${component.files.join(', ')}`),
        ]
        if (report.imports.length) {
          lines.push('', 'Imports:', ...report.imports.map(item => `- ${item}`))
        }
        writeLine(lines.join('\n'))
      }
      catch (error) {
        printError(error instanceof Error ? error.message : 'Failed to analyze project usage', queryFormat(options))
        process.exitCode = 1
      }
    })
}
