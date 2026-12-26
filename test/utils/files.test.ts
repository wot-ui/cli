import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { directoryExists, safeRelative, walkFiles } from '../../src/utils/files'

const tempDirs: string[] = []

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()
    if (dir)
      rmSync(dir, { recursive: true, force: true })
  }
})

describe('utils/files', () => {
  it('walkFiles filters by extension and ignores known folders', () => {
    const root = createTempDir('open-wot-files-')
    mkdirSync(join(root, 'src'), { recursive: true })
    mkdirSync(join(root, 'coverage'), { recursive: true })
    mkdirSync(join(root, 'node_modules/pkg'), { recursive: true })

    writeFileSync(join(root, 'src', 'a.vue'), '<template/>')
    writeFileSync(join(root, 'src', 'b.ts'), 'export {}')
    writeFileSync(join(root, 'coverage', 'skip.vue'), '<template/>')
    writeFileSync(join(root, 'node_modules', 'pkg', 'skip.vue'), '<template/>')

    const files = walkFiles(root, ['.vue']).sort()

    expect(files).toEqual([join(root, 'src', 'a.vue')])
  })

  it('skips linked files even when their names match source extensions', () => {
    const dir = createTempDir('open-wot-links-')
    const root = join(dir, '项目 目录')
    mkdirSync(join(root, 'node_modules'), { recursive: true })
    writeFileSync(join(root, '页面.vue'), '<template/>')
    writeFileSync(join(dir, 'outside.vue'), '<template/>')
    writeFileSync(join(root, 'node_modules', 'vendor.uvue'), '<template/>')
    symlinkSync(join(dir, 'outside.vue'), join(root, 'external.vue'), 'file')
    symlinkSync(join(root, 'node_modules', 'vendor.uvue'), join(root, 'alias.uvue'), 'file')
    symlinkSync(join(root, 'missing.vue'), join(root, 'broken.vue'), 'file')

    expect(walkFiles(root, ['.vue', '.uvue'])).toEqual([join(root, '页面.vue')])
  })

  it('skips directory links with a source extension', () => {
    const root = createTempDir('open-wot-directory-links-')
    mkdirSync(join(root, 'src'))
    symlinkSync(join(root, 'src'), join(root, 'alias.vue'), process.platform === 'win32' ? 'junction' : 'dir')

    expect(walkFiles(root, ['.vue'])).toEqual([])
  })

  it('safeRelative returns dot for root path', () => {
    const root = createTempDir('open-wot-relative-')
    expect(safeRelative(root, root)).toBe('.')
  })

  it('detects directory existence safely', () => {
    const root = createTempDir('open-wot-dir-')
    expect(directoryExists(root)).toBe(true)
    expect(directoryExists(join(root, 'missing'))).toBe(false)
  })
})
