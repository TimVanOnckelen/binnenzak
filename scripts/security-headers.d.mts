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
  /** #108, ADR-0017: per exact pad een eigen CSP (alleen 'self' en 'none'). */
  paden: Record<string, { 'Content-Security-Policy': string }>
  /** #108: de hostnamen van de Pull Zone; de Edge Rules voor "paden" triggeren op https://<hostnaam><pad>. */
  hostnamen: string[]
}

export declare function valideerSecurityHeaders(json: unknown): SecurityHeaders
export declare function laadSecurityHeaders(pad?: string): SecurityHeaders
export declare function edgeRuleUrls(config: SecurityHeaders, pad: string): string[]
export declare function headersVoorPad(config: SecurityHeaders, pad: string): Record<string, string>
export declare function indexBestanden(map: string): string[]
export declare function parseCsp(policy: string): Map<string, string[]>
export declare function cacheControlVoor(pad: string, cache: CacheRegel[]): string | undefined
export declare function vergelijkHeaders(verwacht: Record<string, string>, ontvangen: Headers, bron?: string): string[]
export declare function controleerLive(
  basis: string,
  opties?: { config?: SecurityHeaders; paden?: string[]; foutPaden?: string[]; fetch?: typeof fetch; bron?: string; streng?: boolean; foutSha256?: string; foutHeaders?: boolean },
): Promise<string[]>
export type Argumenten =
  | { modus: 'controleer'; basis: string; paden: string[]; configPad: string; bron: string; streng: boolean; foutPaden: string[]; foutSha256?: string; foutHeaders: boolean }
  | { modus: 'build'; bestand: string; paden: string[]; configPad: string; bron: string }
export declare function leesArgumenten(args: string[], cwd?: string): Argumenten
export declare function metaCsp(policy: string): string
export declare function controleerMetaCsp(html: string, policy: string): string[]
export declare function verbodenLiveHeaders(ontvangen: Headers, eigenHost?: string): string[]
export declare function altSvcNoemtAndereHost(waarde: string, eigenHost: string): boolean
