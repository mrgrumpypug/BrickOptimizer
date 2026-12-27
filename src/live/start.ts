import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { execFile } from 'node:child_process'
import { companion, serviceId } from './server.ts'

const directory = dirname(process.argv[1])
const port = Number(process.argv.find((arg) => arg.startsWith('--port='))?.slice(7) || '41752')
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Choose a valid port with --port=41752.')
const origin = 'http://127.0.0.1:' + port
const app = companion(
  readFileSync(join(directory, 'BrickOptimizer.html'), 'utf8'),
  join(directory, '.brick-cache'),
)
function show() {
  console.log('BrickOptimizer is available at ' + origin)
  if (!process.argv.includes('--open')) return
  const [command, ...args] =
    process.platform === 'win32'
      ? ['rundll32.exe', 'url.dll,FileProtocolHandler', origin]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', origin]
  execFile(command, args, { windowsHide: true }, (err) => {
    if (err) console.log('Open ' + origin + ' in your browser.')
  })
}
app.on('error', async (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    try {
      const r = await fetch(origin + '/status', {
        redirect: 'error',
        signal: AbortSignal.timeout(1500),
      })
      if (r.ok && (await r.text()) === serviceId) {
        show()
        return
      }
    } catch {
      /* Another application owns this port. */
    }
  }
  console.error('Cannot open ' + origin + '. Try another port with --port=41753.')
  process.exitCode = 1
})
app.listen(port, '127.0.0.1', () => {
  show()
  console.log('Close this window or press Ctrl+C to stop the local service.')
})
