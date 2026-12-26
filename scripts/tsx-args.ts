import * as nodeModule from 'node:module'
import { pathToFileURL } from 'node:url'

// Load tsx without starting another CLI IPC server in the same temporary directory.
const require = nodeModule.createRequire(import.meta.url)
const loader = pathToFileURL(require.resolve('tsx')).href
export const tsxArgs = 'register' in nodeModule
  ? ['--import', loader]
  : ['--require', require.resolve('tsx/preflight'), '--loader', loader]
