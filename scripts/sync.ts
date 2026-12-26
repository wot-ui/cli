#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { compare, gt, prerelease, valid } from 'semver'

const TSX_CLI = createRequire(import.meta.url).resolve('tsx/cli')
const EXTRACT_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'extract.ts')

function parseArgs(argv: string[]): { wotDir: string, throughVersion?: string, force: boolean } {
  let wotDir = ''
  let throughVersion: string | undefined
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--wot-dir')
      wotDir = argv[++index]
    else if (argv[index] === '--through-version')
      throughVersion = argv[++index] ?? ''
  }
  if (!wotDir)
    throw new Error('Usage: tsx scripts/sync.ts --wot-dir <checkout> [--through-version <published-version>] [--force]')
  if (throughVersion !== undefined && (valid(throughVersion) !== throughVersion || !throughVersion.startsWith('2.') || prerelease(throughVersion)))
    throw new Error(`Invalid classic Wot UI stable version: ${throughVersion}`)
  return { wotDir, throughVersion, force: argv.includes('--force') }
}

function extract(wotDir: string, version: string, output: string, force: boolean): void {
  const tag = `refs/tags/v${version}`
  process.stdout.write(`  git checkout ${tag}\n`)
  execFileSync('git', ['-C', wotDir, 'checkout', '--detach', tag], { stdio: 'pipe' })
  const args = ['--wot-dir', wotDir, '--output', output, '--expect-version', version]
  if (force)
    args.push('--force')
  execFileSync(process.execPath, [TSX_CLI, EXTRACT_SCRIPT, ...args], { stdio: 'inherit' })
}

function main(): void {
  const { wotDir, throughVersion, force } = parseArgs(process.argv.slice(2))

  process.stdout.write(`\n=== Syncing wot-ui v2 ===\n  source: ${wotDir}\n`)

  const tags = execFileSync('git', ['-C', wotDir, 'tag', '--list', 'v2.*'], { encoding: 'utf8' })
  const versions = tags.trim().split('\n').map(tag => tag.slice(1))
  const stable = versions.filter(version => valid(version) === version && !prerelease(version)).sort(compare)
  if (throughVersion && !stable.includes(throughVersion))
    throw new Error(`Published Wot UI version ${throughVersion} has no matching source tag.`)
  const releases = throughVersion ? stable.filter(version => !gt(version, throughVersion)) : stable
  const latest = releases.at(-1)
  if (!latest)
    throw new Error('No stable v2.x.x tags found.')

  const primaryFile = 'data/v2.json'
  const current = existsSync(primaryFile) ? JSON.parse(readFileSync(primaryFile, 'utf8')).version as string : undefined
  for (const version of releases) {
    const snapshot = `data/v${version}.json`
    const primary = version === latest && (!current || !gt(current, version))
    if (!force && existsSync(snapshot) && (!primary || current === version)) {
      process.stdout.write(`  Snapshot ${snapshot} already exists, skipping\n`)
      continue
    }
    process.stdout.write(`  Extracting v${version}\n`)
    extract(wotDir, version, primary ? primaryFile : snapshot, force)
  }

  process.stdout.write('\nSync complete.\n')
}

main()
