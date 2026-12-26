import type { WotLibrary } from '../types'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const wotPackageNames = { ui: '@wot-ui/ui', x: '@wot-ui/x' } as const

interface Manifest {
  version?: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

interface LibrarySources {
  npmVersion?: string
  localModule?: { path: string, version: string }
  declaration?: string
}

export function readProjectManifest(path: string): Manifest {
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
}

function readManifest(path: string): Manifest | undefined {
  try {
    return readProjectManifest(path) ?? undefined
  }
  catch {
    return undefined
  }
}

export function getLibrarySources(dir: string, library: WotLibrary): LibrarySources {
  const packageName = wotPackageNames[library]
  const npmVersion = readManifest(join(dir, 'node_modules', packageName, 'package.json'))?.version
  const moduleName = library === 'x' ? 'wot-ui-x' : 'wot-ui'
  const modulePaths = [`uni_modules/${moduleName}/package.json`, `src/uni_modules/${moduleName}/package.json`]
  const localModule = modulePaths.map(path => ({ path, version: readManifest(join(dir, path))?.version }))
    .find((item): item is { path: string, version: string } => typeof item.version === 'string' && !!item.version)
  const project = readManifest(join(dir, 'package.json'))
  const declaration = project?.dependencies?.[packageName] ?? project?.devDependencies?.[packageName] ?? project?.peerDependencies?.[packageName]
  return {
    npmVersion: typeof npmVersion === 'string' && npmVersion ? npmVersion : undefined,
    localModule,
    declaration: typeof declaration === 'string' && declaration ? declaration : undefined,
  }
}

export function selectProjectLibrary(dir: string, requested?: unknown): WotLibrary {
  if (requested === 'ui' || requested === 'x')
    return requested
  if (requested !== undefined)
    throw new Error('Invalid --library. Use --library ui or --library x.')

  const x = getLibrarySources(dir, 'x')
  if (!(x.npmVersion || x.localModule || x.declaration))
    return 'ui'
  const ui = getLibrarySources(dir, 'ui')
  if (ui.npmVersion || ui.localModule || ui.declaration)
    throw new Error('Both Wot UI and Wot UI X were detected. Use --library ui or --library x.')
  return 'x'
}
