import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { describeRule, RULE_FIELDS, validRule } from './src/checker/signRules.js'

export function checkerRules() {
  return {
    name: 'checker-rules',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__checker/rule', async (request,response) => {
        const reply = (status,payload) => {
          response.writeHead(status,{'Content-Type':'application/json'})
          response.end(JSON.stringify(payload))
        }
        const local = ['127.0.0.1','::1','::ffff:127.0.0.1']
        const host = request.headers.host
        const origin = request.headers.origin
        if (request.method!=='POST' || request.headers['content-type']!=='application/json' ||
          !local.includes(request.socket.remoteAddress) ||
          !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? '') ||
          ![`http://${host}`,`https://${host}`].includes(origin)) {
          return reply(403,{error:'Saving rules requires the local Vite dev server.'})
        }
        let temporary
        try {
          let body = ''
          for await (const chunk of request) {
            body += chunk
            if (body.length>16000) return reply(413,{error:'Rule data is too large.'})
          }
          const draft = JSON.parse(body)
          if (!validRule(draft)) return reply(400,{error:'Invalid sign rule.'})
          const file = resolve(server.config.publicDir,'signs/rules',`${draft.signId}.json`)
          const original = JSON.parse(await readFile(file,'utf8'))
          const fields = hand => Object.fromEntries(Object.keys(RULE_FIELDS).map(key=>[key,hand[key]]))
          const rule = { signId:draft.signId,status:'confirmed',useTakeVariants:draft.useTakeVariants,hands:draft.hands,dominant:fields(draft.dominant),
            ...(draft.hands==='both' && {other:fields(draft.other)}), takes:original.takes }
          rule.summary = describeRule(rule)
          temporary = file+'.'+randomUUID()+'.tmp'
          await writeFile(temporary,JSON.stringify(rule,null,2)+'\n',{flag:'wx'})
          await rename(temporary,file)
          reply(200,rule)
        } catch (error) {
          if (temporary) await rm(temporary,{force:true}).catch(()=>{})
          server.config.logger.error(`Could not save sign rule: ${error.message}`)
          reply(400,{error:'Could not save sign rule.'})
        }
      })
    },
  }
}
