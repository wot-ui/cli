import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { valid } from 'semver'

const modulePath = 'uni-app-x/uni_modules/wot-ui-x'
const [checkout, version, npmPackage] = process.argv.slice(2)
assert.ok(checkout && version && valid(version) === version && npmPackage, 'Pass a Wot UI checkout, npm version and unpacked X release.')

function git(...args) {
  return execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim()
}

function sha256(contents) {
  return createHash('sha256').update(contents).digest('hex')
}

function moduleDigest(directory, files) {
  const manifest = files.sort().map(file => [file, sha256(readFileSync(join(directory, file)))])
  return sha256(JSON.stringify(manifest))
}

function packageFiles(directory, prefix = '') {
  return readdirSync(join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
    const file = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory())
      return packageFiles(directory, file)
    assert.ok(entry.isFile(), `Unexpected npm package entry: ${file}`)
    return [file]
  })
}

const tag = `refs/tags/v${version}`
assert.equal(git('cat-file', '-t', tag), 'tag', 'The X release tag must have an annotation.')
assert.equal(git('rev-parse', `${tag}^{commit}`), git('rev-parse', 'HEAD'), 'The checkout does not match the X release tag.')
const digest = /^Wot-X-SHA256: ([a-f0-9]{64})$/m.exec(git('for-each-ref', '--format=%(contents)', tag))?.[1]
assert.ok(digest, 'The X release tag has no module digest.')

const pkg = JSON.parse(readFileSync(join(npmPackage, 'package.json'), 'utf8'))
assert.equal(pkg.name, '@wot-ui/x')
assert.equal(pkg.version, version)
assert.equal(moduleDigest(npmPackage, packageFiles(npmPackage)), digest, 'The npm package does not match the X release tag.')
const sourceFiles = git('ls-files', '-z', '--', modulePath).split('\0').filter(Boolean).map(file => file.slice(modulePath.length + 1))
assert.equal(moduleDigest(join(checkout, modulePath), sourceFiles), digest, 'The checked-out module does not match the X release tag.')
process.stdout.write(`Verified @wot-ui/x@${version} and its release tag.\n`)
