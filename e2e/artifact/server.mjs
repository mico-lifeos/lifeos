// Serves the artifact build on one port and a page that frames it on another, so tests see a real cross-origin sandboxed frame.
// The headers imitate Claude's: the page may load only its own files and may not contact other hosts.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const root = join(import.meta.dirname, '../../dist-artifact')
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' }
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname)
  try {
    const body = await readFile(join(root, path))
    res.writeHead(200, { 'content-type': TYPE[extname(path)] ?? 'application/octet-stream', 'content-security-policy': CSP }).end(body)
  } catch { res.writeHead(404).end() }
}).listen(4186)
createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>viewer</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><iframe title="LifeOS" sandbox="allow-scripts allow-same-origin allow-forms" src="http://localhost:4186/artifact.html"></iframe>')).listen(4187)
