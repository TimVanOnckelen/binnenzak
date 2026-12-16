/** Een onderdeelkleur is al gevalideerd door normalizePlan; hier nog eens, want ze komt in een stijl. Bij een ongeldige waarde valt ze terug op een token, geen losse hex. */
export const veiligeKleur = (c: string): string => (/^#[0-9a-f]{6}$/i.test(c) ? c : 'var(--sheet-line-soft)')
