import type { VersionsFile } from '../src/types'
import { gt, prerelease, valid } from 'semver'

const fields = ['props', 'events', 'slots', 'demos', 'cssVars'] as const

function dropped(count: number, base = 0) {
  return base > 0 && count <= base * 0.8
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readObject(file: string, content: string | undefined, errors: string[]) {
  if (content === undefined) {
    errors.push(`${file} 缺失`)
    return
  }
  try {
    const value: unknown = JSON.parse(content)
    if (isObject(value))
      return value
    errors.push(`${file} 应为 JSON 对象`)
  }
  catch {
    errors.push(`${file} 无法解析为 JSON`)
  }
}

function readSnapshot(file: string, content: string | undefined, errors: string[]) {
  const snapshot = readObject(file, content, errors)
  if (!snapshot)
    return
  const { version, components } = snapshot
  if (typeof version !== 'string' || valid(version) !== version || (file.startsWith('v') && !version.startsWith('2.'))) {
    errors.push(`${file} 版本号无效`)
    return
  }
  if (!Array.isArray(components) || !components.every(isObject)) {
    errors.push(`${file} 的 components 应为对象数组`)
    return
  }
  return { version, components }
}

function readIndex(files: Map<string, string>, errors: string[]) {
  const index: VersionsFile = { v2: {}, x: {} }
  const source = readObject('versions.json', files.get('versions.json'), errors)
  if (!source)
    return index
  for (const library of ['v2', 'x']) {
    const entries = source[library]
    if (!isObject(entries)) {
      errors.push(`versions.json 的 ${library} 版本索引无效`)
      continue
    }
    for (const [key, target] of Object.entries(entries)) {
      const entry = `versions.json 的 ${library}.${key}`
      if (typeof target !== 'string' || valid(target) !== target || (library === 'v2' && !target.startsWith('2.'))) {
        errors.push(`${entry} 目标版本无效`)
        continue
      }
      const minor = target.split('.').slice(0, 2).join('.')
      const exact = `${library === 'v2' ? 'v' : 'x-'}${target}.json`
      const exactX = library === 'x' && key === target
      if (!exactX && (key !== minor || prerelease(target)))
        errors.push(`${entry} 与目标版本 ${target} 不匹配`)
      else if (!files.has(exact))
        errors.push(`${entry} 指向的 ${exact} 缺失`)
      else
        index[library][key] = target
    }
  }
  return index
}

function metrics(components: Record<string, unknown>[]) {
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
  const warnings: string[] = []
  const sections: string[] = []
  const index = readIndex(after, errors)
  const latest = new Map<string, string>()
  const files = new Set(['v2.json', 'x.json', ...before.keys(), ...after.keys()])
  for (const file of files) {
    if (file === 'versions.json')
      continue
    const content = after.get(file)
    const snapshot = readSnapshot(file, content, errors)
    if (!snapshot)
      continue
    const classic = file.startsWith('v')
    const library = classic ? 'v2' : 'x'
    const alias = `${library}.json`
    const version = snapshot.version
    const exact = `${classic ? 'v' : 'x-'}${version}.json`
    let baseline = before.has(file) ? readSnapshot(file, before.get(file), warnings) : undefined
    if (!baseline && file !== alias && before.has(alias))
      baseline = readSnapshot(alias, before.get(alias), warnings)
    const old = baseline && metrics(baseline.components)
    const previousVersion = baseline?.version ?? (before.has(file) || before.has(alias) ? '无可用基线' : '首次')
    const rows = [`### ${file}（${previousVersion} → ${version}）`, '', '| 指标 | 条目数（前 → 后） | 覆盖组件数（前 → 后） | 结果 |', '| --- | ---: | ---: | --- |']
    const errorCount = errors.length
    if (file === alias) {
      latest.set(alias, version)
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
      const target = index[library][minor]
      if (!target || gt(version, target) || (!classic && index.x[version] !== version)) {
        errors.push(`${file} 对应的 ${library}.${minor} 版本索引无效`)
      }
      const current = latest.get(alias)
      if (current && gt(version, current))
        errors.push(`${alias} 落后于 ${file}`)
    }
    for (const [position, metric] of metrics(snapshot.components).entries()) {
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
    ...new Set(warnings.map(warning => `- ⚠️ HEAD 中的 ${warning}，已排除该基线。`)),
    ...sections,
  ].join('\n\n')
  return { report, errors }
}
