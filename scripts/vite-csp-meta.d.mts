// Typen voor scripts/vite-csp-meta.mjs, zodat elke vite.config.ts het met typecontrole importeert.
import type { Plugin } from 'vite'
import type { SecurityHeaders } from './security-headers.mjs'

export declare function cspMeta(securityHeaders?: SecurityHeaders): Plugin
