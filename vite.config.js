import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { checkerRules } from './vite.checker.mjs'

export default defineConfig({
  plugins: [react(), checkerRules()],
})
