import type { ComponentMeta, DoctorReport, LintReport, UsageReport } from '../src/types'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { LATEST_PROTOCOL_VERSION, ReadBuffer, serializeMessage } from '@modelcontextprotocol/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findComponent } from '../src/data/metadata'
import { selectProjectLibrary } from '../src/data/project-library'
import { detectVersion, getLatestVersion, resolveVersion } from '../src/data/version'

const cliEntry = resolve('src/index.ts')
const cliArgs = ['--import', import.meta.resolve('tsx'), cliEntry]
const childTimeoutMs = 10_000
// Each CLI integration test launches several Node processes on the CI runner.
const integrationTimeoutMs = 30_000

interface RpcReply {
  result?: { tools?: Array<{ name: string }>, content?: Array<{ text: string }>, isError?: boolean }
  error?: { message: string }
}

describe('wot UI X offline support', () => {
  let project: string

  beforeEach(() => {
    project = mkdtempSync(join(tmpdir(), 'open-wot-x-'))
  })

  afterEach(() => {
    rmSync(project, { recursive: true, force: true })
  })

  function file(relative: string, content: string): void {
    const path = join(project, relative)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }

  function run(args: string[], cwd = project) {
    const result = spawnSync(process.execPath, [...cliArgs, ...args], {
      cwd,
      env: { ...process.env, WOT_DISABLE_UPDATE_CHECK: '1' },
      encoding: 'utf8',
      timeout: childTimeoutMs,
    })
    if (result.error)
      throw result.error
    return result
  }

  it('resolves classic and X snapshots independently at the same version', () => {
    expect(resolveVersion('2.5.0', 'ui')).toBe('v2.5.0')
    expect(resolveVersion('2.5.0', 'x')).toBe('x-2.5.0')
    expect(resolveVersion('2.5', 'x')).toMatch(/^x-2\.5\./)
    expect(resolveVersion('latest', 'x')).toBe(`x-${getLatestVersion('x')}`)
    expect(() => resolveVersion('2.4.0', 'x')).toThrow(/Wot UI X version 2\.4\.0/)
    expect(findComponent('Button', '2.5.0', 'x')?.cssVars).toContainEqual(expect.objectContaining({ name: 'buttonPrimaryBg' }))
    expect(findComponent('SwiperNav', '2.5.0', 'x')?.props).toContainEqual(expect.objectContaining({ name: 'current' }))
    expect(findComponent('Button', '2.4.0')?.cssVars.some(token => token.name.startsWith('--wot-'))).toBe(true)
  })

  it('detects npm and uni_modules with independent versions and explicit overrides', () => {
    file('package.json', JSON.stringify({ dependencies: { '@wot-ui/x': '>=2.5.0 <=2.5.0' } }))
    expect(selectProjectLibrary(project)).toBe('x')
    expect(detectVersion(undefined, project, 'x')).toEqual({ version: '2.5.0', source: 'package.json' })
    file('src/uni_modules/wot-ui-x/package.json', '{"version":"2.5.0"}')
    expect(detectVersion(undefined, project, 'x')).toEqual({ version: '2.5.0', source: 'uni_modules' })
    file('node_modules/@wot-ui/x/package.json', '{"version":"2.6.1"}')
    expect(detectVersion(undefined, project, 'x')).toEqual({ version: '2.6.1', source: 'node_modules' })
    file('uni_modules/wot-ui/package.json', '{"version":"2.4.0"}')
    expect(() => selectProjectLibrary(project)).toThrow('Both Wot UI and Wot UI X')
    expect(selectProjectLibrary(project, 'ui')).toBe('ui')
    expect(detectVersion('2.5.0', project, 'x')).toEqual({ version: '2.5.0', source: 'flag' })
  })

  it('recognizes X declarations with a UTF-8 BOM in queries and doctor', () => {
    const dir = join(project, '中文 project')
    file('中文 project/package.json', '\uFEFF{"dependencies":{"@wot-ui/x":"2.5.0"}}')
    const query = run(['info', 'Button', '--format', 'json'], dir)
    expect(query.status, query.stderr).toBe(0)
    expect(JSON.parse(query.stdout)).toEqual(findComponent('Button', '2.5.0', 'x'))
    const doctor = run(['doctor', dir, '--format', 'json'])
    expect(doctor.status, doctor.stderr).toBe(0)
    expect(JSON.parse(doctor.stdout).checks).toContainEqual(expect.objectContaining({ name: 'wot-ui-installed', status: 'pass' }))
  }, integrationTimeoutMs)

  it('keeps Classic version precedence and dual-library detection with UTF-8 BOMs', () => {
    file('package.json', '\uFEFF{"dependencies":{"@wot-ui/ui":"^2.0.4"}}')
    expect(detectVersion(undefined, project)).toEqual({ version: '2.0.4', source: 'package.json' })
    file('node_modules/@wot-ui/ui/package.json', '\uFEFF{"version":"2.4.0"}')
    expect(detectVersion(undefined, project)).toEqual({ version: '2.4.0', source: 'node_modules' })
    file('src/uni_modules/wot-ui-x/package.json', '\uFEFF{"version":"2.5.0"}')
    expect(() => selectProjectLibrary(project)).toThrow('Both Wot UI and Wot UI X')
    expect(detectVersion(undefined, project, 'x')).toEqual({ version: '2.5.0', source: 'uni_modules' })
  })

  it('selects X from a real query and reports a structured error for a dual-library project', () => {
    file('uni_modules/wot-ui-x/package.json', '{"version":"2.5.0"}')
    const query = run(['info', 'Input', '--format', 'json'])
    expect(query.status, query.stderr).toBe(0)
    const input = JSON.parse(query.stdout) as ComponentMeta
    expect(input.cssVars).toContainEqual(expect.objectContaining({ name: 'inputInnerFontSize', defaultValue: '14px' }))
    file('package.json', '{"dependencies":{"@wot-ui/ui":"2.4.0"}}')
    const ambiguous = run(['info', 'Input', '--format', 'json', '--version', '2.5.0'])
    expect(ambiguous.status).toBe(1)
    expect(JSON.parse(ambiguous.stdout)).toMatchObject({ error: true, message: expect.stringContaining('--library') })
    expect(run(['info', 'Input', '--format', 'json', '--library', 'x']).status).toBe(0)
  }, integrationTimeoutMs)

  it('diagnoses and scans files in the requested directory while excluding vendor sources', () => {
    file('uni_modules/wot-ui-x/package.json', '{"version":"2.5.0"}')
    file('uni_modules/wot-ui-x/Example.vue', '<template><wd-unknown /></template>')
    file('Page.uvue', '<script setup lang="uts">\n</script>\n<template>\n<wd-button text="Save" />\n<wd-unknown />\n</template>')
    file('Card.vue', '<template><wd-button>OK</wd-button></template>')

    const report = JSON.parse(run(['doctor', project, '--format', 'json'], process.cwd()).stdout) as DoctorReport
    expect(report.checks).toContainEqual(expect.objectContaining({ status: 'pass', message: expect.stringContaining('uni_modules/wot-ui-x/package.json') }))
    const usage = JSON.parse(run(['usage', project, '--format', 'json'], process.cwd()).stdout) as UsageReport
    expect(usage.scannedFiles).toBe(2)
    expect(usage.components).toContainEqual(expect.objectContaining({ tag: 'wd-button', count: 2 }))
    const lint = JSON.parse(run(['lint', project, '--format', 'json'], process.cwd()).stdout) as LintReport
    expect(lint).toMatchObject({ scannedFiles: 2, issues: [{ file: 'Page.uvue', line: 5, rule: 'unknown-component' }] })
    const classic = JSON.parse(run(['usage', project, '--library', 'ui', '--format', 'json']).stdout) as UsageReport
    expect(classic.components.find(component => component.tag === 'wd-button')?.files).toEqual(['Card.vue'])
  }, integrationTimeoutMs)

  it('serves X queries through MCP stdio and keeps the default classic in an X project', async () => {
    file('uni_modules/wot-ui-x/package.json', '{"version":"2.5.0"}')
    file('Page.uvue', '<template><wd-unknown /></template>')
    const child = spawn(process.execPath, [...cliArgs, 'mcp', 'serve'], {
      cwd: project,
      env: { ...process.env, WOT_DISABLE_UPDATE_CHECK: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const buffer = new ReadBuffer()
    let requestId = 0
    const pending = new Map<number, (reply: RpcReply) => void>()
    child.stdout.on('data', (chunk) => {
      buffer.append(chunk)
      while (true) {
        const message = buffer.readMessage()
        if (!message)
          break
        if ('id' in message && typeof message.id === 'number')
          pending.get(message.id)?.(message as RpcReply)
      }
    })
    function request(method: string, params: Record<string, unknown>): Promise<RpcReply> {
      const id = ++requestId
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`MCP request timed out: ${method}`))
        }, childTimeoutMs)
        pending.set(id, (reply) => {
          clearTimeout(timer)
          pending.delete(id)
          resolve(reply)
        })
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
      })
    }
    const closed = once(child, 'close')
    try {
      await request('initialize', { protocolVersion: LATEST_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'x-contract', version: '1' } })
      child.stdin.write(serializeMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }))
      const list = await request('tools/list', {})
      expect(list.result?.tools).toContainEqual(expect.objectContaining({ name: 'wot_info' }))
      const classic = await request('tools/call', { name: 'wot_info', arguments: { component: 'Button' } })
      expect(JSON.parse(classic.result!.content![0].text)).toEqual(findComponent('Button'))
      const x = await request('tools/call', { name: 'wot_info', arguments: { component: 'Button', library: 'x', version: '2.5.0' } })
      expect(JSON.parse(x.result!.content![0].text)).toMatchObject({ since: '2.5.0' })
      const invalid = await request('tools/call', { name: 'wot_info', arguments: { component: 'Button', library: 'invalid' } })
      expect(invalid.error || invalid.result?.isError).toBeTruthy()
      const missing = await request('tools/call', { name: 'wot_info', arguments: { component: 'Button', library: 'x', version: '2.4.0' } })
      expect(missing.error?.message ?? missing.result!.content![0].text).toContain('Wot UI X version 2.4.0')
      const lint = await request('tools/call', { name: 'wot_lint', arguments: { dir: project, library: 'x', version: '2.5.0' } })
      expect(JSON.parse(lint.result!.content![0].text)).toEqual(JSON.parse(run(['lint', project, '--library', 'x', '--version', '2.5.0', '--format', 'json']).stdout))
    }
    finally {
      child.kill()
      await closed
    }
  }, integrationTimeoutMs)
})
