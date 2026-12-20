# NOTAM automatiques (20/12/2026)

## Source
- **SOFIA-Briefing** (DGAC) : gratuit, sans compte. Ses [conditions](https://sofia-briefing.aviation-civile.gouv.fr/sofia/pages/cgu.html) placent les contenus publics sous Licence Ouverte 2.0 : ne pas altérer ni dénaturer, citer la source et la date. La météo de SOFIA est exclue (conditions Aeroweb).
- L'interface n'est **pas documentée** : elle peut changer. Une réponse inattendue est une panne affichée, jamais une liste vide.
- Écartés : autorouter (compte et droit d'accès pour chaque utilisateur, données sous licence EAD), FAA (accès sur demande, NOTAM européens incomplets), services payants.

## Ce qui est demandé
- 4 demandes : les 5 régions (du sol au FL 195), puis les 440 terrains par lots de 150. Environ 1 440 NOTAM, 3 Mo avant compression, 20 s. Période : 72 h.
- Les NOTAM propres aux terrains ne sont **pas** dans la réponse des régions : les deux sont nécessaires.
- Toujours toute la France, jamais les terrains du vol : rien ne sort sur l'utilisateur, et tout reste lisible hors ligne.

## Pièges constatés
- Un seul code de terrain inconnu fait refuser tout le lot : `notamSofia.ts` coupe alors en deux jusqu'à l'isoler. 200 terrains d'un coup : refusé.
- `accept-language: *` (ajouté par Node) provoque une erreur 500 chez SOFIA : le relais envoie `fr`.
- Période de 99 h : erreur 500. 72 h passe.

## Règles de l'app
- Chaque demande garde sa date ; l'âge affiché est le plus ancien parmi ce qui sert au vol. Plus de 24 h : « NOTAM trop vieux ».
- Vol au-delà des 72 h : signalé. Terrain hors de France : jamais demandé, signalé. Terrain sans code chez SOFIA : signalé aussi.
- « Sur la route » : zone du NOTAM (ligne Q) à moins de 10 NM. « Plus large ou plus haut » : rayon de plus de 75 NM ou à partir du FL 115 (JUGÉ).
- Titres : code Q officiel traduit (sujet et état). Code inconnu : affiché tel quel. « À lire d'abord » ne change que l'ordre.
- Horaires (champ D) : montrés tels quels, avec « horaires à vérifier » ; l'app n'en déduit rien.
- Ajout à la main : secours, remplacé dès que SOFIA couvre le lieu.
