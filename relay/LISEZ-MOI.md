# Relais météo et NOTAM

Petit programme gratuit, hébergé chez Cloudflare, qui donne à l'app une météo fraîche (METAR, TAF, SIGMET d'aviationweather.gov) et les
NOTAM français (SOFIA-Briefing, DGAC). Ces sites refusent d'être lus directement par une page web ; le relais les lit et transmet.

- Il ne reçoit rien sur toi : ni position, ni route, ni nom. Il ne tient aucun journal. Pour les NOTAM, l'app demande toujours toute la France.
- S'il tombe en panne, l'app garde la météo du paquet de données, comme avant.
- Offre gratuite : 100 000 demandes par jour. L'app en fait une toutes les 15 minutes quand elle est ouverte (météo), et 4 par heure (NOTAM).
- NOTAM : `/notam/fir` (régions) et `/notam/ad?c=…` (150 terrains au plus). Interface de SOFIA non documentée : si elle change, l'app dit « NOTAM non reçus ».

## Le mettre en ligne (une seule fois)

1. Créer un compte gratuit sur https://dash.cloudflare.com/sign-up et confirmer l'adresse e-mail.
2. Dans ce dossier : `npx wrangler login`, puis accepter dans la page qui s'ouvre.
3. `npx wrangler deploy` : l'adresse s'affiche (`https://lim-meteo.….workers.dev`).
4. Mettre cette adresse dans `DEFAULT_RELAY_URL` (`apps/app/src/wxRelay.ts`), puis pousser.
5. `npx wrangler logout` pour retirer l'accès de cet ordinateur.

## Mettre à jour après une modification

`npx wrangler login`, `npx wrangler deploy`, puis `npx wrangler logout`, dans ce dossier.

La liste des stations est dans `tools/weather-stations.mjs` (par zone, la source oublie des terrains). Pour la refaire : `node tools/build-weather-stations.mjs` suivi des fichiers de terrains du paquet, la copier dans `lim-nav-data/tools`, puis remettre le relais en ligne.

## Essayer sans compte

`npm run essai` dans ce dossier, puis ouvrir http://localhost:8787. Tests : `npm test`.
Pour brancher l'app dessus : lancer Vite avec `VITE_WX_RELAY=http://localhost:8787`.
