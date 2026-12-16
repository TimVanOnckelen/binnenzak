/** Een onderdeelkleur is al gevalideerd door normalizePlan; hier nog eens, want ze komt in een stijl. */
export const veiligeKleur = (c: string): string => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#777777')
