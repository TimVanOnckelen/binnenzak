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
export declare function vergelijkHeaders(verwacht: Record<string, string>, ontvangen: Headers, bron?: string): string[]
export declare function controleerLive(
  basis: string,
  opties?: { config?: SecurityHeaders; paden?: string[]; fetch?: typeof fetch; bron?: string },
): Promise<string[]>
export type Argumenten =
  | { modus: 'controleer'; basis: string; paden: string[]; configPad: string; bron: string }
  | { modus: 'build'; bestand: string; paden: string[]; configPad: string; bron: string }
export declare function leesArgumenten(args: string[], cwd?: string): Argumenten
export declare function metaCsp(policy: string): string
export declare function controleerMetaCsp(html: string, policy: string): string[]
