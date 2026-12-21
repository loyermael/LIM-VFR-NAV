# Hébergement (21/12/2026)

| Quoi | Adresse | Publié par |
|---|---|---|
| App | https://nav.lim-technologies.fr (Worker `lim-nav`) | `.github/workflows/cloudflare.yml` à chaque push |
| Données et PDF des VAC | https://nav-data.lim-technologies.fr (Worker `lim-nav-data`) | tâche horaire de `lim-vfr-nav-data` |
| Ancienne app et anciennes données | GitHub Pages | inchangé, gardé en secours pendant la transition |
| Relais météo | Worker `lim-meteo` | à la main |

- L'adresse des données est fixée à la construction (`VITE_DATA_URL`) ; sans elle, l'app utilise GitHub Pages.
- Les deux dépôts ont besoin du secret `CLOUDFLARE_API_TOKEN` (modèle « Edit Cloudflare Workers »). Le propriétaire le crée et le colle lui-même.
- Changer d'adresse = nouvelle app pour le navigateur : les données locales de l'ancienne adresse ne suivent pas (sauvegarde ou synchro nécessaire).
- Publier à la main : `npm run build -w @lim/app` avec `VITE_DATA_URL`, puis `npx wrangler@4 deploy --config cloudflare/wrangler.toml`.
- Limites gratuites : 20 000 fichiers et 25 Mio par fichier ; les fichiers statiques ne comptent pas dans les 100 000 requêtes par jour.
