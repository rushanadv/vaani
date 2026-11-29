import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { checkerReferences } from './vite.checker.mjs'

export default defineConfig({
  plugins: [react(), checkerReferences()],
})
