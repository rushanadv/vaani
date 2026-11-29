import 'dotenv/config'
import restart from 'vite-plugin-restart'
import wasm from 'vite-plugin-wasm'
import { nodePolyfills } from 'vite-plugin-node-polyfills'

export default {
    root: 'sources/',
    envDir: '../',
    publicDir: '../static/',
    base: '/drive/',
    server:
    {
        host: true,
        open: true
    },
    build:
    {
        outDir: '../../public/drive',
        emptyOutDir: true,
        sourcemap: false
    },
    plugins:
    [
        wasm(),
        restart({ restart: [ '../static/**' ] }),
        nodePolyfills()
    ]
}
