import { describe, expect, it } from 'vitest'
import { checkMetadata } from '../scripts/metadata-quality'

function fixture() {
  const components = Array.from({ length: 100 }, () => ({
    props: [1, 2],
    events: [1],
    slots: [1],
    demos: [1],
    cssVars: [1],
  }))
  const snapshot = JSON.stringify({ version: '2.5.1', components })
  const files = new Map([
    ['v2.json', snapshot],
    ['v2.5.1.json', snapshot],
    ['x.json', snapshot],
    ['x-2.5.1.json', snapshot],
    ['versions.json', '{"v2":{"2.5":"2.5.1"},"x":{"2.5":"2.5.1","2.5.1":"2.5.1"}}'],
  ])
  return { components, files }
}

describe('sync quality report', () => {
  it('checks unchanged data without reporting unchanged historical snapshots', () => {
    const { files } = fixture()
    const { errors, report } = checkMetadata(files, files)
    expect(errors).toEqual([])
    expect(report).toContain('### v2.json')
    expect(report).toContain('### x.json')
    expect(report).not.toContain('### v2.5.1.json')
  })

  it('detects a missing column even if the committed baseline is already broken', () => {
    const { files, components } = fixture()
    for (const component of components.slice(1))
      component.cssVars = []
    const broken = JSON.stringify({ version: '2.5.1', components })
    files.set('v2.json', broken)
    files.set('v2.5.1.json', broken)
    const { errors, report } = checkMetadata(files, files)
    expect(errors).toHaveLength(2)
    expect(report).toContain('| cssVars | 1 → 1 | 1 → 1 | ❌')
  })

  it('blocks a 20% coverage drop in a new historical snapshot with unchanged totals', () => {
    const { files, components } = fixture()
    const after = new Map(files)
    for (const component of components.slice(0, 20))
      component.events = []
    for (const component of components.slice(20, 40))
      component.events.push(2)
    after.set('v2.5.0.json', JSON.stringify({ version: '2.5.0', components }))
    const { errors, report } = checkMetadata(files, after)
    expect(errors).toHaveLength(1)
    expect(report).toContain('v2.5.0.json 的 events')
    expect(report).toContain('| events | 100 → 100 | 100 → 80 | ❌')
  })

  it.each([39, 40])('checks X totals independently when %i props disappear', (removed) => {
    const { files, components } = fixture()
    for (const component of components.slice(0, removed))
      component.props.pop()
    const after = new Map(files)
    const snapshot = JSON.stringify({ version: '2.5.1', components })
    after.set('x.json', snapshot)
    after.set('x-2.5.1.json', snapshot)
    const { errors } = checkMetadata(files, after)
    expect(errors).toHaveLength(removed === 40 ? 2 : 0)
  })

  it('rejects deleted snapshots, inconsistent aliases and stale indexes', () => {
    const { files } = fixture()
    const after = new Map(files)
    after.delete('x-2.5.1.json')
    after.set('versions.json', '{}')
    const { report } = checkMetadata(files, after)
    expect(report).toContain('x-2.5.1.json 缺失')
    expect(report).toContain('x.json 与 x-2.5.1.json 不一致')
    expect(report).toContain('版本索引无效')
  })
})
