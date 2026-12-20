/** « Ne plus afficher » l'avertissement de démarrage : choix de l'utilisateur, propre à cet appareil (jamais dans une sauvegarde). */
export const WARNING_KEY = "lim.warning.hidden.v1";

export function loadWarningHidden(): boolean {
  try { return localStorage.getItem(WARNING_KEY) === "1"; } catch { return false; }
}

export function saveWarningHidden(hidden: boolean): void {
  try { if (hidden) localStorage.setItem(WARNING_KEY, "1"); else localStorage.removeItem(WARNING_KEY); } catch { /* stockage bloqué : l'écran reviendra */ }
}
