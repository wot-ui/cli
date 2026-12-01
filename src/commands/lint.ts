import type { Command } from 'commander'
import { resolve } from 'node:path'
import process from 'node:process'
import { writeJson, writeLine } from '../utils/output'
import { lintProject } from '../utils/scanner'
import { formatStatusLabel } from '../utils/terminal'
import { addQueryOptions, normalizeQueryOptions, printError, queryFormat } from './shared'

export function registerLintCommand(program: Command): void {
  addQueryOptions(program.command('lint').argument('[dir]', 'Project directory', '.').description('Lint wot-ui usage'))
    .action((dir, options) => {
      try {
        const query = normalizeQueryOptions(options, resolve(dir))
        const report = lintProject(resolve(dir), query.version, query.library)
        if (query.format === 'json') {
          writeJson(report)
          return
        }

        if (!report.issues.length) {
          writeLine(`No lint issues found. Scanned files: ${report.scannedFiles}`)
          return
        }

        const lines = [
          `Scanned files: ${report.scannedFiles}`,
          ...report.issues.map(issue => `${formatStatusLabel(issue.severity)} ${issue.file}:${issue.line} [${issue.rule}] ${issue.message}`),
        ]
        writeLine(lines.join('\n'))
      }
      catch (error) {
        printError(error instanceof Error ? error.message : 'Failed to lint project', queryFormat(options))
        process.exitCode = 1
      }
    })
}
