import type { McpServer } from '@modelcontextprotocol/server'
import type { UpdateCheckOptions } from '../utils/update-check'
import process from 'node:process'
import * as z from 'zod/v4'
import packageJson from '../../package.json'
import { findComponent, listComponents, loadResolvedMetadata, matchesChangelogVersion, toComponentSummary, toDemoSummary } from '../data/metadata'
import { wotLibraries } from '../types'
import { lintProject } from '../utils/scanner'
import { getCliUpdateStatus } from '../utils/update-check'

function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

function compactJsonText(value: unknown): string {
  return JSON.stringify(value)
}

const libraryInput = z.enum(wotLibraries).optional().describe('Component library: ui (classic default) or x (Wot UI X).')

export interface RegisterMcpToolsOptions {
  updateCheckOptions?: Partial<UpdateCheckOptions>
}

export function registerMcpTools(server: McpServer, options: RegisterMcpToolsOptions = {}): void {
  server.registerTool('wot_status', {
    description: 'Get wot-ui MCP server and CLI update status.',
    inputSchema: z.object({}),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  }, async () => {
    const update = await getCliUpdateStatus({
      currentVersion: packageJson.version,
      packageName: packageJson.name,
      ...options.updateCheckOptions,
    })

    return {
      content: [{
        type: 'text',
        text: jsonText({
          server: {
            name: 'wot-ui',
            version: packageJson.version,
          },
          cli: update,
        }),
      }],
    }
  })

  server.registerTool('wot_list', {
    description: 'List available wot-ui components.',
    inputSchema: z.object({ version: z.string().optional(), library: libraryInput }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async ({ version, library }) => {
    const components = listComponents(version, library).map(toComponentSummary)
    return { content: [{ type: 'text', text: compactJsonText({ components }) }] }
  })

  server.registerTool('wot_info', {
    description: 'Get props, events, slots, and CSS variables or Wot UI X theme tokens for a component.',
    inputSchema: z.object({ component: z.string(), version: z.string().optional(), library: libraryInput }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async ({ component, version, library }) => {
    const result = findComponent(component, version, library)
    if (!result)
      return { isError: true, content: [{ type: 'text', text: `Component not found: ${component}` }] }
    return { content: [{ type: 'text', text: jsonText(result) }] }
  })

  server.registerTool('wot_doc', {
    description: 'Get component markdown documentation.',
    inputSchema: z.object({ component: z.string(), version: z.string().optional(), library: libraryInput }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async ({ component, version, library }) => {
    const result = findComponent(component, version, library)
    if (!result?.doc)
      return { isError: true, content: [{ type: 'text', text: `Documentation not found: ${component}` }] }
    return { content: [{ type: 'text', text: result.doc }] }
  })

  server.registerTool('wot_demo', {
    description: 'Get component demo code or list demos.',
    inputSchema: z.object({ component: z.string(), demo: z.string().optional(), version: z.string().optional(), library: libraryInput }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async ({ component, demo, version, library }) => {
    const result = findComponent(component, version, library)
    if (!result)
      return { isError: true, content: [{ type: 'text', text: `Component not found: ${component}` }] }
    if (!demo)
      return { content: [{ type: 'text', text: jsonText({ demos: (result.demos ?? []).map(toDemoSummary) }) }] }
    const matched = result.demos?.find(item => item.name.toLowerCase() === demo.toLowerCase())
    if (!matched)
      return { isError: true, content: [{ type: 'text', text: `Demo not found: ${demo}` }] }
    return { content: [{ type: 'text', text: jsonText(matched) }] }
  })

  server.registerTool('wot_token', {
    description: 'Get classic component CSS variables or Wot UI X theme tokens.',
    inputSchema: z.object({ component: z.string().optional(), version: z.string().optional(), library: libraryInput }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async ({ component, version, library }) => {
    if (!component) {
      const components = listComponents(version, library).map(item => ({ name: item.name, cssVars: item.cssVars }))
      return { content: [{ type: 'text', text: jsonText({ components }) }] }
    }
    const result = findComponent(component, version, library)
    if (!result)
      return { isError: true, content: [{ type: 'text', text: `Component not found: ${component}` }] }
    return { content: [{ type: 'text', text: jsonText({ name: result.name, cssVars: result.cssVars }) }] }
  })

  server.registerTool('wot_changelog', {
    description: 'Get changelog entries for the selected component library.',
    inputSchema: z.object({ version: z.string().optional(), library: libraryInput, component: z.string().optional() }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }, async ({ version, component, library }) => {
    const metadata = loadResolvedMetadata(version, library)
    const entries = (metadata.changelog ?? []).filter((entry) => {
      const versionMatches = !version || (library === 'x' && version === 'latest')
        || (library === 'x' && /^\d+\.\d+$/.test(version) && entry.version.startsWith(`${version}.`))
        || matchesChangelogVersion(entry.version, version)
      const componentMatches = component ? (entry.components ?? []).some(item => item.toLowerCase() === component.toLowerCase()) : true
      return versionMatches && componentMatches
    })
    return { content: [{ type: 'text', text: jsonText({ entries }) }] }
  })

  server.registerTool('wot_lint', {
    description: 'Lint a local project for Wot UI issues. Select library x to scan .uvue files.',
    inputSchema: z.object({ dir: z.string().optional(), version: z.string().optional(), library: libraryInput }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  }, async ({ dir, version, library }) => {
    const report = lintProject(dir ?? process.cwd(), version, library)
    return { content: [{ type: 'text', text: jsonText(report) }] }
  })
}
