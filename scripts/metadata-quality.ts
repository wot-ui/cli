import type { MetadataFile, VersionsFile } from '../src/types'
import { gt, prerelease, valid } from 'semver'

const fields = ['props', 'events', 'slots', 'demos', 'cssVars'] as const

function dropped(count: number, base = 0) {
  return base > 0 && count <= base * 0.8
}

function metrics({ components }: MetadataFile) {
  const count = components.length
  return [
    { name: 'components', total: count, coverage: count },
    ...fields.map((name) => {
      const sizes = components.map(component => Array.isArray(component[name]) ? component[name].length : 0)
      return { name, total: sizes.reduce((sum, size) => sum + size, 0), coverage: sizes.filter(Boolean).length }
    }),
  ]
}

export function checkMetadata(before: Map<string, string>, after: Map<string, string>) {
  const errors: string[] = []
  const sections: string[] = []
  const index: VersionsFile = JSON.parse(after.get('versions.json') ?? '{}')
  const latest = {
    v2: JSON.parse(after.get('v2.json') ?? '{}').version,
    x: JSON.parse(after.get('x.json') ?? '{}').version,
  }
  const files = new Set([...before.keys(), ...after.keys(), 'v2.json', 'x.json'])
  for (const file of files) {
    if (file === 'versions.json')
      continue
    const content = after.get(file)
    if (!content) {
      errors.push(`${file} 缺失`)
      continue
    }
    const classic = file.startsWith('v')
    const library = classic ? 'v2' : 'x'
    const alias = `${library}.json`
    const snapshot: MetadataFile = JSON.parse(content)
    const version = snapshot.version
    if (!valid(version) || valid(version) !== version || (classic && !version.startsWith('2.'))) {
      errors.push(`${file} 版本号无效`)
      continue
    }
    const exact = `${classic ? 'v' : 'x-'}${version}.json`
    const previous = before.get(file) ?? before.get(alias)
    const baseline: MetadataFile | undefined = previous ? JSON.parse(previous) : undefined
    const old = baseline && metrics(baseline)
    const rows = [`### ${file}（${baseline?.version ?? '首次'} → ${version}）`, '', '| 指标 | 条目数（前 → 后） | 覆盖组件数（前 → 后） | 结果 |', '| --- | ---: | ---: | --- |']
    const errorCount = errors.length
    if (file === alias) {
      if (content !== after.get(exact))
        errors.push(`${alias} 与 ${exact} 不一致`)
      if (prerelease(version) || (baseline && gt(baseline.version, version)))
        errors.push(`${alias} 默认稳定版本回退或指向预发布版`)
    }
    else if (file !== exact) {
      errors.push(`${file} 文件名与内部版本不一致`)
    }
    if (!prerelease(version)) {
      const minor = version.split('.').slice(0, 2).join('.')
      const target = index[library]?.[minor]
      if (!valid(target) || !target.startsWith(`${minor}.`) || prerelease(target) || gt(version, target)
        || !after.has(`${classic ? 'v' : 'x-'}${target}.json`) || (!classic && index.x?.[version] !== version)) {
        errors.push(`${file} 对应的 ${library}.${minor} 版本索引无效`)
      }
      if (valid(latest[library]) && gt(version, latest[library]))
        errors.push(`${alias} 落后于 ${file}`)
    }
    for (const [position, metric] of metrics(snapshot).entries()) {
      const prior = old?.[position]
      const failed = (metric.name === 'components' && metric.total < 50) || metric.coverage < snapshot.components.length * 0.4
        || dropped(metric.total, prior?.total) || dropped(metric.coverage, prior?.coverage)
      if (failed)
        errors.push(`${file} 的 ${metric.name} 未通过数量或覆盖检查`)
      rows.push(`| ${metric.name} | ${prior?.total ?? '—'} → ${metric.total} | ${prior?.coverage ?? '—'} → ${metric.coverage} | ${failed ? '❌' : '✅'} |`)
    }
    if (file === alias || content !== before.get(file) || errors.length !== errorCount)
      sections.push(rows.join('\n'))
  }

  const report = [
    '## Wot UI 离线数据检查',
    errors.length ? errors.map(error => `- ❌ ${error}`).join('\n') : '✅ 通过。以下列出默认数据和变更快照。',
    ...sections,
  ].join('\n\n')
  return { report, errors }
}
