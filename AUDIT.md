# Audit L!M VFR Nav (22/12/2026)

> Constats 1 à 5 corrigés le 22/12/2026 et revérifiés avec le GPS simulé. Les autres restent à faire.

Axes : interface, facilité d'usage, accessibilité. Version auditée : `f447c7b`, sur https://nav.lim-technologies.fr. Aucun code modifié.

## 1. Verdict

L'app est solide : aucun texte trop pâle mesuré sur les pages parcourues, pas de débordement général à 390 px, perte du GPS bien signalée. Le problème numéro un : **une route vide peut remplacer la route suivie en plein vol**, et le guidage disparaît. Viennent ensuite des informations qui trompent : « Aucune VAC » alors qu'elle existe, un temps restant qui ressemble à une heure, deux séries de ronds numérotés sur la carte.

## 2. Périmètre

**Testé** avec le GPS simulé (`?sim` et `?sim=loss`) et des données de test, app vierge au départ :
- premier démarrage, installation des données France, carte, menu d'un aérodrome, téléchargement d'une VAC ;
- création, tracé, activation et remplacement d'une route ; Log, Carburant, Espaces, NOTAM ;
- Avion, Météo, Mes vols, Docs, Données, Réglages, Calques ;
- téléphone 390 × 844, écran étroit 320 × 640, téléphone couché 844 × 390, ordinateur 1440 × 900 ; de jour et de nuit sur téléphone.

**Hypothèses** : pilote seul, en préparation puis en vol (coup d'œil bref, une main, soleil, turbulences). Une information de vol trompeuse passe avant l'esthétique.

**Mesures** : contrastes, tailles des cibles et noms des boutons calculés par script. Les textes dessinés dans la carte ne sont pas couverts par la mesure des contrastes.

**Pas vérifié** : vrai téléphone et vrais doigts, vraie fenêtre de position, hors ligne (le navigateur utilisé bloque cette fonction, d'où les seules erreurs relevées dans la console), lecteur d'écran réel, textes anglais, tablette debout, connexion au compte, fiche de centrage complète, Espagne.

## 3. Constats

### 1. Une route vide peut remplacer la route suivie en vol
- **Gravité** : majeur
- **Où** : Route, « Nouvelle route », « Activer » ; `NavScreen.tsx:401` et `:471`, `App.tsx:440` (`requestActivate`)
- **Preuve** : en vol simulé vers WPT01, créer une route sans point, « Activer », « Remplacer ». Prochain, Relèvement et Distance passent à `---` et le tracé disparaît. La question promet pourtant « Le guidage passera au premier point de Nouvelle route 2 ».
- **Effet** : le pilote perd son guidage. « Annuler » le rend, mais seulement tant que le bandeau est affiché.
- **Correction** : bouton « Activer » indisponible sous 2 points, aux deux endroits, avec la raison à côté (« Place au moins deux points »). Même refus dans `requestActivate`.
- **Effort** : petit

### 2. « Aucune VAC » alors que la carte est disponible
- **Gravité** : majeur
- **Où** : menu d'un aérodrome, `AdMenu.tsx:37` ; Docs, `DocsScreen.tsx:432`, texte `dl.noVacHint`
- **Preuve** : LFEK affiche « Aucune VAC » en bouton pâle. Toucher ce bouton télécharge la VAC du SIA et l'affiche sur la carte. LFFU affiche la même chose alors qu'il est dans l'index publié. Dans Docs, « VAC manquante » demande d'importer un PDF à la main pour LFEK et LFLT, tous deux dans l'index.
- **Effet** : le pilote croit que la carte n'existe pas, ou va la chercher sur le site du SIA pour rien.
- **Correction** : écrire « Télécharger la VAC » en bouton normal. Garder « Aucune VAC » si l'index ne contient pas le terrain. Dans Docs, la ligne lance le même téléchargement (`fetchVac`) ; l'import à la main reste le secours.
- **Effort** : moyen

### 3. Deux séries de ronds numérotés sur la carte
- **Gravité** : majeur
- **Où** : carte, `MapView.tsx:1513`, `styles.css:63` (`.bubble`) et `:161` (`.wp`)
- **Preuve** : les ronds « 1, 2, 5 » devant l'avion (position prévue dans 1, 2 et 5 minutes) ressemblent aux points « 1, 2, 3 » de la route : même forme, même police, 26 px contre 32 px. Pendant le tracé, on voit deux « 1 » et deux « 2 ». Aucune unité n'est écrite.
- **Effet** : en un coup d'œil, on peut prendre une position prévue pour un point de la route. Ils peuvent aussi se chevaucher entre eux.
- **Correction** : de petits traits en travers de la ligne de vitesse, avec « 1 min », « 2 min », « 5 min » en 12 px à côté. Les ronds numérotés restent réservés à la route. Masquer ces repères pendant le tracé.
- **Effort** : petit

### 4. Le temps restant ressemble à une heure
- **Gravité** : majeur
- **Où** : case Distance, `App.tsx:1428`, `formatDuration` (`packages/core/src/display.ts:164`)
- **Preuve** : sous « 31.3 NM », l'app écrit « 22:44 », soit 22 min 44 s. Aucun mot ne le dit. Vu aussi « 18:46 », presque l'heure réelle à ce moment-là.
- **Effet** : le pilote peut lire une heure d'arrivée.
- **Correction** : écrire « 23 min », et « 1 h 05 » au-delà d'une heure. Les secondes ne servent que sous 2 minutes (« 1 min 30 »).
- **Effort** : petit

### 5. « Carburant insuffisant » alors que rien n'a été saisi
- **Gravité** : majeur
- **Où** : Carburant, `fuel.ts` (`level`), `AircraftScreens.tsx:574` ; Log, `LogSheet.tsx:147` et `:229`
- **Preuve** : avion avec seulement vitesse et consommation. Carburant affiche en rouge « Carburant insuffisant, manque 21.4 L » et « capacité utilisable 0.0 L ». Le Log affiche « Autonomie totale 0:00 ».
- **Effet** : une fausse alerte rouge habitue à ignorer la vraie, et « 0:00 » se lit comme une mesure.
- **Correction** : distinguer « pas saisi » de « zéro ». Sans réservoir ou sans carburant saisi : bloc orange « À compléter » avec un bouton vers le champ manquant, et `—` à la place de `0:00`.
- **Effort** : moyen

### 6. Des fonctions impossibles au clavier
- **Gravité** : majeur pour qui utilise l'app au clavier, sans effet au doigt
- **Où** : boutons d'import de `DocsScreen.tsx:391`, `NavScreen.tsx:431` et `:439`, `NotamTab.tsx:222`, `WxTabs.tsx:52` ; pages posées sur la carte (`.screen`, `styles.css:129`)
- **Preuve** : dans Docs, la touche Tab saute « Importer des documents » (le champ est masqué par `hidden`). À l'inverse, elle passe par la carte et les points de la route, cachés sous la page : 4 arrêts invisibles avec une route de 3 points.
- **Effet** : l'import est inaccessible, et on ne sait plus où l'on se trouve. Contraire aux règles WCAG 2.1.1 et 2.4.11.
- **Correction** : un vrai bouton qui ouvre le champ de fichier, comme déjà fait dans Données. Mettre l'attribut `inert` sur la carte quand une page la recouvre entièrement.
- **Effort** : petit

### 7. Le bouton jaune met en avant la mauvaise action
- **Gravité** : mineur
- **Où** : liste des routes, `styles.css:595` ; page d'une route, `NavScreen.tsx:471`
- **Preuve** : dans la liste, le seul bouton jaune est « Désactiver » la route suivie. Sur une route neuve, le jaune est sur « Activer » alors que le texte dit de toucher « Tracer ».
- **Effet** : l'œil va d'abord sur l'action qui arrête le guidage, ou sur une action inutile.
- **Correction** : supprimer la règle `styles.css:595`. Sous 2 points, mettre « Tracer » en jaune et « Activer » en neutre.
- **Effort** : petit

### 8. Après « Terminer », la route sort de l'écran
- **Gravité** : mineur
- **Où** : page d'une route sur téléphone, `App.tsx:1964`
- **Preuve** : trois points posés, « Terminer » : la carte se réduit sans se recadrer et aucun des trois points n'est visible.
- **Effet** : on ne peut pas vérifier d'un regard ce qu'on vient de tracer.
- **Correction** : dans ce bouton, relancer le cadrage qui existe déjà (`setFit` avec `force: true`) après le retour du panneau.
- **Effort** : petit

### 9. Trois consignes différentes pour choisir l'avion
- **Gravité** : mineur
- **Où** : `i18n.ts:307`, `:821`, `:836`
- **Preuve** : Route dit « onglet Log », Carburant dit « onglet Centrage » (absent de cette page), Log dit « écran Avion ». Le bouton « Créer un avion » du Log ouvre une liste vide où il faut encore toucher « Nouvel avion ».
- **Effet** : le nouvel utilisateur cherche. C'est un passage obligé avant tout calcul.
- **Correction** : la même phrase et le même bouton « Choisir un avion » dans les trois pages. « Créer un avion » ouvre directement une fiche neuve.
- **Effort** : petit

### 10. Espaces sur téléphone : la réponse est hors de l'écran
- **Gravité** : mineur
- **Où** : `SpacesTab.tsx`, `styles.css:1202`
- **Preuve** : à 390 × 844, les réglages de zoom prennent deux lignes et il reste environ 60 px pour la coupe. Il faut faire défiler pour lire « 8 espaces à vérifier ». La coupe fait 560 px au minimum : l'arrivée est coupée même au zoom ×1. Couché, la coupe n'est pas visible à l'ouverture.
- **Effet** : on ouvre la page sans voir ni la réponse ni le dessin complet.
- **Correction** : sur téléphone, mettre « 8 espaces à vérifier » en une ligne tout en haut, les zooms sous la coupe, et retirer la largeur minimale au zoom ×1. Cela change l'ordre validé le 20/12 : maquette d'abord.
- **Effort** : moyen

### 11. Le message de la VAC reste sur la carte
- **Gravité** : mineur
- **Où** : `App.tsx:904` et `:1485`
- **Preuve** : « VAC LFEK : SIA 03 NOV 2022 » était encore affiché environ une minute après, y compris sur la page Route où il masque une partie du tracé. Le code ne le retire que si on le touche.
- **Effet** : un message fini cache la carte.
- **Correction** : le retirer après 6 s en cas de succès. Une erreur reste jusqu'à l'appui.
- **Effort** : petit

### 12. Une saisie invalide disparaît sans explication
- **Gravité** : mineur
- **Où** : `ui/UnitField.tsx:32`
- **Preuve** : écrire « abc » dans Vitesse propre puis passer au champ suivant : le champ se vide, sans message.
- **Effet** : on peut croire la valeur enregistrée.
- **Correction** : garder le texte, entourer le champ et écrire « Nombre attendu, par exemple 100 ».
- **Effort** : petit

### 13. Noms absents ou en anglais pour les lecteurs d'écran
- **Gravité** : mineur
- **Où** : `App.tsx:1922` (filtre de plafond), `MapView.tsx:1507` et `:1517`
- **Preuve** : le curseur du plafond n'a aucun nom. L'avion et ses repères s'annoncent « Map marker », la carte « Map ».
- **Effet** : une personne malvoyante ne sait pas ce qu'elle règle ni ce qui est montré.
- **Correction** : nommer le curseur « Filtre de plafond », l'avion « Mon avion », la carte « Carte ». Cacher les repères de vitesse aux lecteurs d'écran.
- **Effort** : petit

### 14. Les deux points « Page 1/2 » sont trop petits
- **Gravité** : mineur
- **Où** : `styles.css:1657`
- **Preuve** : zone à toucher de 64 × 18 px, pour 24 px au minimum. Sur ordinateur, elle touche le texte « QNH 1013 ».
- **Effet** : on ouvre une case au lieu de changer de page. Le glissement fonctionne et limite la gêne.
- **Correction** : zone de 44 px de haut placée à cheval sur le haut du bandeau, avec des points de même taille.
- **Effort** : petit

### 15. Petits textes coupés ou techniques
- **Gravité** : cosmétique
- **Preuve et correction** :
  - Carburant : « Embarqué 0.0 L » sort de 30 px à gauche de l'écran. L'aligner à gauche quand la valeur est basse, comme c'est déjà fait à droite (`AircraftScreens.tsx:554`).
  - Log : « Z min » se lit « Z mir » dans sa case. Écrire « Zmin ».
  - Écran de 320 px : le titre « Aide à la navigation » est coupé. Réduire le titre sous 360 px.
  - Téléphone couché : l'onglet « Carburant » est coupé. Réduire le texte des onglets.
  - Données : « créés par npm run data:weather » et « npm run data:openaip » (`i18n.ts:367`, `:492`) ne parlent qu'à un développeur. Les retirer.
- **Effort** : petit

## 4. À garder

- Contrastes : aucun texte sous le seuil sur les pages mesurées, de jour comme de nuit.
- Perte du GPS : alerte rouge claire et valeurs remplacées par `---`, jamais de fausse position.
- « Annuler » après l'activation d'une route, et la question posée en vol avant de la remplacer.
- Bande d'état en tête de Données et téléchargement d'un pays en un seul appui.
- NOTAM : résumé en tête, titre en français, texte officiel dessous.
- Cadre de sélection au clavier de 3 px, bien visible partout.
- Points de la route déplaçables aux flèches du clavier et nommés (« Point 1 : LFEK »).
- Réglages : lisibles et bien alignés sur téléphone et ordinateur.

## 5. Plan

1. **Sécurité en vol, petits efforts** : constats 1, 3, 4, 7.
2. **Informations trompeuses** : constats 2 et 5.
3. **Parcours de la route** : constats 8, 9, 11, 12.
4. **Accessibilité** : constats 6, 13, 14.
5. **Finitions** : constat 15.
6. **Avec maquette d'abord** : constat 10.

## 6. Par rapport aux audits de novembre

Comparaison avec `AUDIT_UI_UX_GENERAL.md` (12/11/2026), pour les points revus :
- **Réglé** : débordements sur téléphone (UX-03), barre du haut (UX-04), points de la route accessibles au clavier (UX-16, en partie), cases du Log passées de 15 à 40 px (UX-01).
- **Reste** : avion et repères sans vrai nom (UX-16).
- **Nouveau** : tous les autres constats de ce rapport.
