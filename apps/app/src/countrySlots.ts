/**
 * Données de plusieurs pays en même temps. Chaque pays range les siennes à part : la France garde les emplacements d'origine
 * (« airspaces »), les autres pays ajoutent leur code (« airspaces@es »). Rien n'est donc à convertir sur les appareils existants.
 */
export const BASE_COUNTRY = "fr";

export const slotId = (id: string, country: string): string => (country === BASE_COUNTRY ? id : `${id}@${country}`);

export function slotParts(slot: string): { id: string; country: string } {
  const m = /^(.+)@([a-z]{2})$/.exec(slot);
  return m ? { id: m[1] as string, country: m[2] as string } : { id: slot, country: BASE_COUNTRY };
}

export interface CountryPart<T> { readonly country: string; readonly data: T }

/** Remplace la donnée d'un pays (ou l'ajoute) ; le pays de base reste en tête, les autres par ordre alphabétique. */
export function putPart<T extends { readonly id: string }>(parts: readonly CountryPart<T>[], country: string, data: T): CountryPart<T>[] {
  const rank = (c: string) => (c === BASE_COUNTRY ? "" : c);
  return [...parts.filter((p) => p.country !== country || p.data.id !== data.id), { country, data }].sort((a, b) => rank(a.country).localeCompare(rank(b.country)));
}

/** Données relues au démarrage : elles ne remplacent jamais celles déjà reçues depuis. */
export const fillParts = <T extends { readonly id: string }>(current: readonly CountryPart<T>[], stored: readonly CountryPart<T>[]): CountryPart<T>[] =>
  stored.filter((p) => !current.some((c) => c.country === p.country && c.data.id === p.data.id)).reduce((all, p) => putPart(all, p.country, p.data), [...current]);

/** Garde le résultat tant que les parties sont les mêmes objets : changer un jeu ne redessine pas les autres. */
export function memoParts<A, B>(merge: (parts: readonly A[]) => B): (parts: readonly A[]) => B {
  let last: { parts: readonly A[]; out: B } | null = null;
  return (parts) => {
    if (!last || last.parts.length !== parts.length || last.parts.some((p, i) => p !== parts[i])) last = { parts, out: merge(parts) };
    return last.out;
  };
}
