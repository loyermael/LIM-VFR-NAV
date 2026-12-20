# Relais météo

Petit programme gratuit, hébergé chez Cloudflare, qui donne à l'app une météo fraîche (METAR, TAF, SIGMET). Le site officiel
américain (aviationweather.gov) refuse d'être lu directement par une page web ; le relais le lit et transmet.

- Il ne reçoit rien sur toi : ni position, ni route, ni nom. Il ne tient aucun journal.
- S'il tombe en panne, l'app garde la météo du paquet de données, comme avant.
- Offre gratuite : 100 000 demandes par jour. L'app en fait une toutes les 15 minutes quand elle est ouverte.

## Le mettre en ligne (une seule fois)

1. Créer un compte gratuit sur https://dash.cloudflare.com/sign-up et confirmer l'adresse e-mail.
2. Dans ce dossier : `npx wrangler login`, puis accepter dans la page qui s'ouvre.
3. `npx wrangler deploy` : l'adresse s'affiche (`https://lim-meteo.….workers.dev`).
4. Mettre cette adresse dans `DEFAULT_RELAY_URL` (`apps/app/src/wxRelay.ts`), puis pousser.
5. `npx wrangler logout` pour retirer l'accès de cet ordinateur.

## Essayer sans compte

`npm run essai` dans ce dossier, puis ouvrir http://localhost:8787. Tests : `npm test`.
Pour brancher l'app dessus : lancer Vite avec `VITE_WX_RELAY=http://localhost:8787`.
