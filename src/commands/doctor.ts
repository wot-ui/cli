import type { Command } from 'commander'
import { resolve } from 'node:path'
import process from 'node:process'
import { selectProjectLibrary } from '../data/project-library'
import { writeJson, writeLine } from '../utils/output'
import { diagnoseProject } from '../utils/project'
import { formatStatusLabel } from '../utils/terminal'
import { addQueryOptions, normalizeQueryOptions, printError, queryFormat } from './shared'

export function registerDoctorCommand(program: Command): void {
  addQueryOptions(program.command('doctor').argument('[dir]', 'Project directory', '.').description('Diagnose a wot-ui project'))
    .action((dir, options) => {
      try {
        const library = selectProjectLibrary(resolve(dir), options.library)
        const query = library === 'ui' ? normalizeQueryOptions(options, resolve(dir)) : { format: queryFormat(options) }
        const report = diagnoseProject(resolve(dir), library)
        if (query.format === 'json') {
          writeJson(report)
          return
        }

        const lines = [
          `Directory: ${report.dir}`,
          ...report.checks.map(check => `${formatStatusLabel(check.status)} ${check.name}: ${check.message}${check.suggestion ? ` | ${check.suggestion}` : ''}`),
        ]
        writeLine(lines.join('\n'))
      }
      catch (error) {
        printError(error instanceof Error ? error.message : 'Failed to diagnose project', queryFormat(options))
        process.exitCode = 1
      }
    })
}
