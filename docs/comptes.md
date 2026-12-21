# Comptes et synchronisation (21/12/2026)

État : serveur et base (Europe de l'Ouest) installés le 21/12/2026 ; il manque le secret `RESEND_API_KEY` et un essai réel. Appli **pas ouverte aux pilotes** (branche `comptes`, à fusionner après l'essai).

- **Serveur** : `compte/` (Cloudflare Worker + base D1), adresse prévue `https://nav-compte.lim-technologies.fr`. Pas de mot de passe : code à 6 chiffres par e-mail (Resend), valable 10 minutes, 5 essais, usage unique, lié à l'appareil qui l'a demandé.
- **Cloisonnement** : le compte vient toujours du jeton de connexion, jamais d'un identifiant envoyé par l'appli. Jetons et codes gardés sous forme d'empreinte. Session fermée après un an sans usage.
- **Contenu** : un document JSON par compte (900 Ko au plus), avec numéro de version ; la fusion se fait dans l'appli (`syncCore.ts`), le serveur ne lit pas le contenu.
- **Synchronisés** : routes, avions, chargements, plan carburant, 11 réglages d'affichage (`PREF_KEYS`). **Jamais** : position, vols, documents, clé NOTAM, QNH, calage, référence d'altitude GPS.
- **Limites** (`LIMITES`) : 5 codes par heure et par adresse, 10 par connexion internet, 90 par jour en tout (Resend gratuit : 100).
- **Ancienne synchro GitHub** : gardée sur les appareils déjà reliés, remplacée dès la connexion à un compte.
- **Tests** : `npm test` dans `compte/`, `account.test.ts` dans l'appli.

## Mise en ligne (avec l'accord du propriétaire)
1. Propriétaire : compte Resend, domaine d'envoi `compte.lim-technologies.fr` (enregistrements DNS sur ce sous-domaine seulement, messagerie OVH non touchée), clé d'envoi limitée à ce domaine.
2. Fait : `ACCOUNT_CONTACT` = `contact@lim-technologies.fr` (redirection OVH ; réception à vérifier).
3. Fait : `wrangler d1 create lim-nav-compte`, reporter `database_id` dans `compte/wrangler.toml`, `wrangler d1 migrations apply lim-nav-compte --remote`, `wrangler deploy`.
4. Propriétaire : poser lui-même le secret `RESEND_API_KEY`.
5. Essayer avec une vraie adresse, puis seulement fusionner `comptes` dans `master` (l'appli se publie alors toute seule).
6. Plus tard : retirer `https://loyermael.github.io` de `ORIGINES` et la synchro GitHub.
