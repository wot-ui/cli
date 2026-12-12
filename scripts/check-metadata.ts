import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { checkMetadata } from './metadata-quality'

function git(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

const isSnapshot = (file: string) => /^(?:versions|v2|x|(?:v2\.|x-)[\w.-]+)\.json$/.test(file)
const tracked = git('ls-tree', '--name-only', 'HEAD:data').split('\n').filter(isSnapshot)
const before = new Map(tracked.map(file => [file, git('show', `HEAD:data/${file}`)]))
const files = readdirSync('data').filter(isSnapshot)
const after = new Map(files.map(file => [file, readFileSync(`data/${file}`, 'utf8')]))
const { report, errors } = checkMetadata(before, after)
process.stdout.write(`${report}\n`)
if (errors.length)
  process.exitCode = 1
