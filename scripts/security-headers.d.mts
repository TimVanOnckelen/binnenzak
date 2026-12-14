// Typen voor scripts/security-headers.mjs, zodat vite.config.ts, de tests en Playwright het
// met typecontrole kunnen importeren.

export declare const HEADERS_PAD: string
export declare class ConfigFout extends Error {}

export interface CacheRegel {
  patroon: string
  cacheControl: string
}
export interface SecurityHeaders {
  headers: Record<string, string>
  cache: CacheRegel[]
}

export declare function valideerSecurityHeaders(json: unknown): SecurityHeaders
export declare function laadSecurityHeaders(pad?: string): SecurityHeaders
export declare function parseCsp(policy: string): Map<string, string[]>
export declare function cacheControlVoor(pad: string, cache: CacheRegel[]): string | undefined
export declare function vergelijkHeaders(verwacht: Record<string, string>, ontvangen: Headers): string[]
export declare function controleerLive(
  basis: string,
  opties?: { config?: SecurityHeaders; paden?: string[]; fetch?: typeof fetch },
): Promise<string[]>
export declare function metaCsp(policy: string): string
export declare function controleerMetaCsp(html: string, policy: string): string[]
