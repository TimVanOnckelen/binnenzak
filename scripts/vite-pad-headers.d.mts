// Typen voor scripts/vite-pad-headers.mjs, zodat elke vite.config.ts het met typecontrole importeert.
import type { Plugin } from 'vite'
import type { SecurityHeaders } from './security-headers.mjs'

export declare function padHeaders(securityHeaders?: SecurityHeaders): Plugin
