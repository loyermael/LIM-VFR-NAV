# Reprise de L!M VFR Nav (22/12/2026)

App web de navigation VFR (React, TypeScript, Vite). Lire aussi `CLAUDE.md`, `docs/design.md` (règles d'interface), `docs/hebergement.md`, `docs/comptes.md`.

## Où sont les choses
- App : ce dossier, dépôt `loyermael/LIM-VFR-NAV`, branche `master`. Ne jamais toucher à l'ancien dossier `L!M VFR Nav`.
- Données : dossier voisin `lim-nav-data`, dépôt `loyermael/lim-vfr-nav-data`, branche `main`.
- En ligne (Cloudflare) : app `nav.lim-technologies.fr`, données `nav-data.…`, comptes `nav-compte.…` (dossier `compte/`, base D1 en Europe de l'Ouest).
- L'ancienne adresse GitHub Pages reste publiée pendant la transition.

## Fait
- France et Espagne : espaces, terrains, obstacles, villes, météo, VAC. Données mises à jour automatiquement.
- Hébergement Cloudflare avec publication automatique ; comptes facultatifs (e-mail + code), envoi d'un vrai code reçu.
- 21-22/12 : données notées installées mais absentes retéléchargées seules ; proposition d'installer l'app sur mobile ; demande de position à l'appui ; barre du haut avec « Carte » ; Réglages refaits ; « Page 1/2 » ; page d'une route à côté de la carte, « Tracer » réduit le panneau.

## Reste à faire
1. Essais du propriétaire sur téléphone et tablette : fenêtre de position, tracé d'une route, synchro du compte entre deux appareils (routes, avions, réglages).
2. Confirmer que `contact@lim-technologies.fr` reçoit bien les messages, avant d'inviter des pilotes.
3. Transférer ses données depuis l'ancienne adresse, puis inviter 2 ou 3 pilotes.
4. Plus tard, sur accord : retirer la synchro GitHub et l'ancienne adresse.
- Pas demandé, ne pas coder : NOTAM espagnols, météo et villes des Canaries, erreur 521 du domaine nu.

## Décisions et raisons
- Cloudflare plutôt que GitHub Pages : plus solide, et le domaine y était déjà.
- Compte par e-mail et code, sans mot de passe : les autres pilotes n'ont pas à créer de compte GitHub.
- La clé NOTAM, la position, les vols et les documents ne partent jamais sur le serveur des comptes.
- Données officielles jamais inventées : source, date et licence partout. openAIP est en CC BY-NC : app gratuite, données jamais commitées ici (`data/` ignoré).
- Hors ligne d'abord ; textes en français et en anglais dans `i18n.ts` ; jaune réservé à l'action principale.
- Pas de nom de classe CSS commençant par `ad` ou contenant `-ad` : bloqueur de publicité.
- « Direct vers… » s'ouvre par la case « Prochain » : le bouton « Carte » a pris sa place.
- Script de données modifié : le changer dans les deux dossiers `tools`, sans écraser `publish-data.yml` du dépôt de données. Publier l'app avant les données si elle doit les comprendre.

## Commandes (depuis ce dossier)
- Installer : `npm ci`. Lancer : `npm run dev -w @lim/app` (ou `Lancer-LIM-Nav.bat`). Ne pas arrêter le serveur du port 5174, c'est celui du propriétaire.
- Tester : `npm test`, `npm run typecheck`, et `node --test worker.test.mjs` dans `compte/`.
- Construire comme en ligne : variable `VITE_DATA_URL=https://nav-data.lim-technologies.fr`, puis `npm run build -w @lim/app`.
- Mettre l'app en ligne : commit puis `git push origin master` ; GitHub publie sur Cloudflare en 1 à 2 minutes.
- Serveur des comptes, à la main et avec l'accord du propriétaire : dans `compte/`, `npx wrangler@4 login`, `npx wrangler@4 deploy`, puis `npx wrangler@4 logout`.
- Secrets : `CLOUDFLARE_API_TOKEN` dans GitHub, `RESEND_API_KEY` dans Cloudflare. Posés par le propriétaire, jamais demandés ni écrits ici.

## Problèmes connus
- Un refus de position gardé par le téléphone ne se lève que dans ses réglages ; l'app affiche la marche à suivre.
- Sans pays installé, l'encadré « Choisir mon pays » au milieu de la carte peut gêner la pose des points.
- Tablette ou téléphone : après une publication, il faut parfois fermer et rouvrir l'app deux fois.
- Sur ordinateur, la bande vide sous la carte pendant le tracé a été corrigée sans nouvelle vérification à l'écran.
- iPhone et iPad : l'app installée ne partage pas ses données avec Safari ; passer par le compte ou une sauvegarde.
- Le navigateur intégré de Claude n'active pas les service workers : tester le hors ligne dans un Edge séparé.
