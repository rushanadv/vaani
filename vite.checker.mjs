import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEMO_SIGNS, validTemplate } from './src/checker/levelOne.js'

export function checkerReferences() {
  return {
    name: 'checker-references',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__checker/reference', async (request, response) => {
        const reply = (status, payload) => {
          response.writeHead(status, { 'Content-Type': 'application/json' })
          response.end(JSON.stringify(payload))
        }
        const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
        const origin = request.headers.origin
        const host = request.headers.host
        if (request.method !== 'POST' || request.headers['content-type'] !== 'application/json' ||
          !local.includes(request.socket.remoteAddress) ||
          !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? '') ||
          ![ `http://${host}`, `https://${host}` ].includes(origin)) {
          return reply(403, { error: 'Saving references requires the local Vite dev server.' })
        }
        try {
          let body = ''
          for await (const chunk of request) {
            body += chunk
            if (body.length > 60000) { reply(413, { error: 'Reference too large.' }); return }
          }
          const { signId, frames } = JSON.parse(body)
          if (!DEMO_SIGNS.includes(signId) || !validTemplate(frames)) return reply(400, { error: 'Invalid reference features.' })
          const root = resolve(server.config.publicDir, 'signs/my-refs', signId)
          await mkdir(root, { recursive: true })
          for (let n = 1; n <= 3; n++) {
            try {
              const relative = `signs/my-refs/${signId}/${n}.json`
              await writeFile(resolve(root, `${n}.json`), JSON.stringify({ signId, frames })+'\n', { flag: 'wx' })
              return reply(201, { path: relative })
            } catch (error) {
              if (error.code !== 'EEXIST') throw error
            }
          }
          return reply(409, { error: 'All three reference slots are filled.' })
        } catch (error) {
          server.config.logger.error(`Checker reference save failed: ${error.message}`)
          return reply(400, { error: 'Could not save reference JSON.' })
        }
      })
    },
  }
}
