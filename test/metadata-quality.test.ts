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

  it('reports malformed snapshots, aliases and index together with their filenames', () => {
    const { files } = fixture()
    const after = new Map(files)
    after.set('v2.5.1.json', '{')
    after.set('v2.json', 'null')
    after.set('x.json', '{"version":"2.5.1"}')
    after.set('x-2.5.1.json', '{"version":"2.5.1","components":[null]}')
    after.set('versions.json', '{')
    const { errors, report } = checkMetadata(files, after)
    for (const file of after.keys()) {
      expect(errors.some(error => error.startsWith(file))).toBe(true)
      expect(report).toContain(`❌ ${file}`)
    }
    expect(report).toContain('components')
  })

  it('warns about a corrupt baseline and still compares repairs with the previous alias', () => {
    const { files, components } = fixture()
    const before = new Map(files)
    before.set('v2.5.1.json', '{')
    const { errors, report } = checkMetadata(before, files)
    expect(errors).toEqual([])
    expect(report).toContain('⚠️')
    expect(report).toContain('v2.5.1.json')
    for (const component of components.slice(0, 20))
      component.events = []
    const repaired = JSON.stringify({ version: '2.5.1', components })
    files.set('v2.5.1.json', repaired)
    files.set('v2.json', repaired)
    expect(checkMetadata(before, files).errors).toContainEqual(expect.stringContaining('v2.5.1.json 的 events'))
  })

  it('keeps absolute limits when both the old snapshot and alias are unreadable', () => {
    const { files, components } = fixture()
    const before = new Map(files).set('v2.json', '{').set('v2.5.1.json', '{}')
    const { errors, report } = checkMetadata(before, files)
    expect(errors).toEqual([])
    expect(report).toContain('无可用基线')
    const small = JSON.stringify({ version: '2.5.1', components: components.slice(0, 49) })
    files.set('v2.json', small)
    files.set('v2.5.1.json', small)
    expect(checkMetadata(before, files).errors).toContainEqual(expect.stringContaining('v2.5.1.json 的 components'))
  })

  it.each([
    ['v2', '2.6', '2.6.0'],
    ['x', '2.6', '2.6.0'],
    ['x', '2.6.0', '2.6.0'],
    ['v2', '2.6', '2.5.1'],
    ['x', '2.6.0', '2.5.1'],
    ['v2', '2.6', null],
  ])('rejects an extra invalid index entry %s.%s → %s', (library, key, target) => {
    const { files } = fixture()
    const index = JSON.parse(files.get('versions.json')!)
    index[library][key] = target
    const after = new Map(files).set('versions.json', JSON.stringify(index))
    expect(checkMetadata(files, after).errors).toContainEqual(expect.stringContaining(`${library}.${key}`))
  })

  it('allows an exact X prerelease key without making it the stable minor target', () => {
    const { files, components } = fixture()
    const version = '2.6.0-beta.1'
    const index = JSON.parse(files.get('versions.json')!)
    index.x[version] = version
    const after = new Map(files).set('versions.json', JSON.stringify(index))
    after.set(`x-${version}.json`, JSON.stringify({ version, components }))
    expect(checkMetadata(files, after).errors).toEqual([])
    index.x['2.6'] = version
    after.set('versions.json', JSON.stringify(index))
    expect(checkMetadata(files, after).errors).toContainEqual(expect.stringContaining('x.2.6'))
  })
})
