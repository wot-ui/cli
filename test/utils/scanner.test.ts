import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listComponents } from '../../src/data/metadata'
import { analyzeUsage, lintProject } from '../../src/utils/scanner'

vi.mock('../../src/data/metadata', () => ({
  listComponents: vi.fn(),
}))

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

describe('utils/scanner', () => {
  beforeEach(() => {
    vi.mocked(listComponents).mockReturnValue([
      { name: 'Button', tag: 'wd-button', props: [{ name: 'old-type', deprecated: true, replacement: 'type' }] },
      { name: 'Cell', tag: 'wd-cell', props: [] },
    ] as any)
  })

  it('analyzes component usage and imports from vue files', () => {
    const dir = createTempDir('open-wot-scanner-usage-')
    writeFileSync(join(dir, 'page.vue'), `
<template>
  <wd-button />
  <wd-button />
  <wd-cell />
</template>
<script setup lang="ts">
import { useToast } from '@wot-ui/ui'
</script>
`)

    const report = analyzeUsage(dir)
    const button = report.components.find(item => item.tag === 'wd-button')

    expect(report.scannedFiles).toBe(1)
    expect(button?.count).toBe(2)
    expect(report.imports).toContain('@wot-ui/ui')
  })

  it('lints unknown tags, empty button content and deprecated props', () => {
    const dir = createTempDir('open-wot-scanner-lint-')
    writeFileSync(join(dir, 'lint.vue'), `
<template>
  <wd-unknown />
  <wd-button old-type />
  <wd-button />
</template>
`)

    const report = lintProject(dir)
    const rules = report.issues.map(issue => issue.rule)

    expect(report.scannedFiles).toBe(1)
    expect(rules).toContain('unknown-component')
    expect(rules).toContain('deprecated-prop')
    expect(rules).toContain('button-content')
  })

  it.each(['ui', 'x'] as const)('counts only real %s elements in nested templates', (library) => {
    const dir = createTempDir('open-wot-template-')
    const file = library === 'x' ? 'page.uvue' : 'page.vue'
    writeFileSync(join(dir, file), `<template>
  <!-- <wd-shadow /><wd-button /> -->
  <view title="<wd-attr />" :label="'<wd-button />'">{{ "<wd-text />" }}</view>
  <component :is="choice" />
  <template v-if="visible"><wd-cell /><wd-cell /></template>
  <wd-button>OK</wd-button>
  <wd-missing />
</template>`)

    const usage = analyzeUsage(dir, undefined, library)
    expect(usage.components.map(item => [item.tag, item.count])).toEqual([
      ['wd-cell', 2],
      ['wd-button', 1],
      ['wd-missing', 1],
    ])
    expect(lintProject(dir, undefined, library).issues).toEqual([
      expect.objectContaining({ rule: 'unknown-component', message: expect.stringContaining('wd-missing') }),
    ])
  })

  it('applies button rules to exact elements and bound attributes', () => {
    const dir = createTempDir('open-wot-buttons-')
    writeFileSync(join(dir, 'page.vue'), `<template>
  <wd-button-group />
  <wd-button title="old-type" :icon="name" />
  <wd-button :disabled="count > 1" :old-type="value" />
  <wd-button>Save</wd-button>
</template>`)

    const issues = lintProject(dir).issues.filter(issue => issue.rule !== 'unknown-component')
    expect(issues.map(issue => [issue.rule, issue.line])).toEqual([
      ['button-content', 4],
      ['deprecated-prop', 4],
    ])
  })

  it('keeps inline HTML tags in non-HTML templates discoverable', () => {
    const dir = createTempDir('open-wot-inline-html-')
    writeFileSync(join(dir, 'page.vue'), `<template lang="pug">
<wd-button />
<wd-missing />
</template>`)

    expect(analyzeUsage(dir).components.map(item => item.tag)).toEqual(['wd-button', 'wd-missing'])
    expect(lintProject(dir).issues.map(issue => issue.rule)).toEqual(['unknown-component', 'button-content'])
  })

  it('checks nested button content without counting attributes or comments as text', () => {
    const dir = createTempDir('open-wot-button-content-')
    writeFileSync(join(dir, 'page.vue'), `<template>
  <wd-button><view title="a > b" /><!-- note --></wd-button>
  <wd-button><view title="a > b">Save</view></wd-button>
  <wd-button><text>{{ label }}</text></wd-button>
</template>`)

    expect(lintProject(dir).issues).toEqual([expect.objectContaining({ rule: 'button-content', line: 2 })])
  })
})
