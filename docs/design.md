# Design : UX type SDVFR, direction artistique L!M Debrief

## Principe
- **UX** : celle de SDVFR Next, analysée sur 8 captures d'écran de l'utilisateur (09/11/2026, Android, portrait). Objectif : intuitif sans mode d'emploi.
- **DA** : celle de L!M Debrief, « carnet de vol sous un panneau d'instruments » : papier chaud `#F3F1EA`, encre `#15191D`, un seul rouge signal, jaune de marque `#FFD700` en touches, filets (3 px en tête, 1 px entre) au lieu d'ombres douces, rayon unique de 2 px, Archivo condensé en capitales (titres, boutons), IBM Plex Sans (texte), IBM Plex Mono (toutes les valeurs mesurées). Variante nuit : encre en fond, papier en texte.
- **Différence avec SDVFR** : SDVFR est un thème sombre bleu marine avec valeurs cyan ; nous gardons l'organisation et les gestes, mais habillés papier/encre (jour) et encre/papier (nuit). Pas de cyan, pas de bleu marine.
- **Cockpit** : cibles de 56 px minimum, chiffres de vol en grand, contraste fort, aucun geste fin obligatoire.

## Ce que montrent les captures SDVFR (à reproduire)
1. **Carte (écran principal)** : carte plein écran. En haut, **barre d'outils d'icônes défilante** (profil/avion, route, direct, réglages, centrer, cartes, relief, profil vertical, chrono). En bas, **grille de données 2 lignes × 3 colonnes** : vitesse sol, route suivie, prochain point / altitude, relèvement vers le point, distance + temps restant. Chrono en bas au centre, échelle en bas à gauche, **bouton rond de calques** en bas à droite, icône « GPS perdu » en haut au centre.
2. **Tracé** : route en noir avec points numérotés dans des cercles ; ligne directe vers le prochain point en vert ; **ligne de recoupement** en violet ; avion avec vecteur vitesse ; espaces en bleu (contrôlés) et rouge (interdits/réglementés) avec nom et plancher/plafond ; obstacles avec hauteur sol et altitude ; mode jour et mode nuit.
3. **Cartes raster** (IGN OACI) en fond, avec **VAC en vignette géoréférencée** près de l'avion, et **profil vertical en écran partagé** sous la carte (route, points numérotés, relief vert, espaces en rectangles).
4. **Tiroir latéral droit** : Options ; Météo (Metar, Taf, Sigmet, Wintem, Radar) ; Cartes en ligne ; Cartes (France IGN OACI, Espagne, Italie…) avec carte active mise en évidence ; Surcouches perso (fichiers importés) ; **filtre de plafond** (curseur en niveaux de vol).
5. **Log de nav** : tableau en lignes de segments, **segment en cours en couleur**, colonnes à deux niveaux (valeur principale grande, valeur secondaire petite en italique) ; colonne de points à droite avec fréquence ; onglets en bas **Log / Profil / Carburant / Centrage**, bouton rond de réglages.
6. **Réglages** : unités (altitude, distance), format des coordonnées, échelle, icône de l'appareil, mode clair/sombre, **couleurs personnalisables** (avion et vecteur, ligne de nav, ligne de recoupement, trace live, trace enregistrée), épaisseurs.
7. **Profil vertical** : plein écran, curseur le long de la route, légende des espaces traversés.
8. **Documents** : arbre par pays/catégorie (AIP, AZBA, GEOMAP, ICA, MISC, SUPAIP, ULM) avec cases à cocher et gros bouton « Mettre à jour » ; onglets **Traces / Documents / Produits / Points perso**.

## Gabarit de L!M VFR Nav (J0)
```
┌ [Route][Direct][Réglages][Centrer][Cartes][Relief][Profil][Chrono][Docs] ┐ barre d'outils défilante
│                                                                          │
│                         CARTE plein écran                                │
│  échelle                    chrono                         ( calques )   │
├──────────────────────────────────────────────────────────────────────────┤
│  VITESSE SOL   │   ROUTE      │   PROCHAIN POINT                         │ grille de données
│  ALTITUDE      │   RELÈVEMENT │   DISTANCE · TEMPS                       │ valeurs mono, `---` sans GPS
└──────────────────────────────────────────────────────────────────────────┘
```
Tiroir de calques à droite (Météo, Cartes, Surcouches, Filtre de plafond). Écrans « Nav » et « Docs » : plein écran avec **onglets contextuels en bas** (Log / Profil / Carburant / Centrage ; Traces / Documents / Produits / Points perso).
Les valeurs affichent `---` tant qu'aucun GPS n'est branché : on n'invente jamais une valeur.

## Cases de la grille touchables (décidé le 09/11/2026)
Toucher une case ouvre ses réglages, sans passer par Réglages :
- **Altitude** : QNH du jour (− / + / saisie / STD), mode (Altitude QNH, Niveau de vol, GPS brute), calage sur l'altitude d'un terrain, source de l'altitude GPS (AMSL ou ellipsoïde), unité. Le label de la case affiche toujours le mode et le QNH réglé (« ALT QNH 1013 », « NIV. VOL 1003 »), avec une étoile si un calage est actif.
- **Vitesse sol, route, relèvement, distance** : choix de l'unité (ou magnétique / vrai).
- **Honnêteté** : sans baromètre, altitude QNH et niveau de vol sont **estimés depuis l'altitude GPS** (atmosphère standard) ; l'altimètre de bord reste la référence. Le QNH et le calage saisis sont abandonnés après 6 h (retour à 1013, avec message) pour ne jamais voler avec le réglage de la veille sans le savoir.

## Log de nav (J2) : colonnes de SDVFR
Z vol / Z min, Rm / Cm, DSD / DIST / DTA, TSV / TAV, Report.
- **TSV = temps sans vent** : distance ÷ vitesse propre (TAS) ; base de calcul.
- **TAV = temps avec vent** : distance ÷ vitesse sol (GS), donc TSV corrigé du vent. Sert aux heures de passage estimées et au carburant.
- Rm = route magnétique, Cm = cap magnétique (Cm = Rm corrigé de la dérive). DSD = distance depuis le départ, DTA = distance restante, Z min = altitude minimale de sécurité : lecture déduite des captures, à confirmer par l'utilisateur à la livraison de J2.

## Unités : un choix par information (décidé le 09/11/2026)
Chaque information a sa propre unité, réglable dans Réglages : vitesse sol (kt, km/h, mph, m/s), altitude (ft, m), distance (NM, km, SM, m), vitesse verticale (ft/min, m/s), pression QNH (hPa, inHg), et la référence des angles route et relèvement (magnétique ou vrai). Défaut : kt, ft, NM, ft/min, hPa, magnétique (usage aviation). Le choix est mémorisé sur l'appareil. Le calcul reste en SI (`packages/core/src/display.ts`).

## Règles
1. Une action fréquente = un bouton visible, jamais derrière un menu.
2. Utilisable d'un pouce, avec des gants, en portrait et en paysage.
3. Un chiffre = une unité ; angle vrai ou magnétique toujours indiqué (`°M` / `°V`).
4. Rouge : position de l'avion et alertes prioritaires. Couleurs de tracé (route, direct, recoupement, traces) : jetons personnalisables dans les réglages, jamais en dur.
5. Ordinateur : mêmes jetons, mise en page large (carte + panneau de log de nav à côté), clavier et souris.
6. On ne reprend ni les visuels, ni les icônes, ni les textes de SDVFR : même organisation, identité L!M.

## Source unique
`apps/app/src/ui/tokens.css` reprend les noms et valeurs de `L!M Debrief/src/ui/tokens.css`. Polices et licences OFL dans `apps/app/src/ui/fonts/` (embarquées, aucun chargement réseau). Aucun style en dur dans les composants ; une couleur nouvelle se crée d'abord en jeton.

## Couleur (passe légère du 09/11/2026)
Uniquement des couleurs de la charte Debrief, jamais de couleur en dur :
- **Jaune de marque** (`--brand`) : action principale de l'écran, et rien d'autre de notable (texte toujours sombre). Un choix sélectionné ou ouvert est en encre pleine, sans jaune (décidé le 19/12/2026 : trop proche de l'orange de prudence).
- **Pastille d'état du GPS** (haut gauche de la carte) : affichée seulement s'il y a quelque chose à savoir : losange orange (faible ou périmé), triangle rouge (perdu), gris (pas de GPS) **et** un mot. Rien quand le GPS est bon (cockpit silencieux, 19/12/2026).
- **Rouge signal** : toujours réservé à l'avion et aux alertes (perte du GPS, modèle magnétique périmé).
- Pistes si besoin plus tard : couleurs de tracé (route, direct, recoupement, traces) en jetons réglables, comme dans SDVFR.

### Chiffres en couleur (09/11/2026)
**Décision finale : une seule couleur pour tous les chiffres** (une première version avait une couleur par famille, écartée par l'utilisateur). Jeton `--data-figure` dans `tokens.css` : bleu marine très sombre `#0a2a66` en jour (contraste 13,1:1 sur le fond de la grille ; l'encre fait 16,9:1), bleu pâle `#c7dcff` en nuit (13,3:1). Un premier bleu plus clair (`#2f5f9a`, 6,2:1) a été écarté : il se voyait moins que le noir. La couleur ajoute une teinte mais retire du contraste ; le tout noir reste disponible dans Réglages. Sur une case ouverte (fond jaune) le chiffre repasse en sombre. Réglages → « Chiffres de vol » permet de revenir au tout noir. Pour changer la couleur : une seule ligne à modifier.

### Fond (09/11/2026)
Le défaut est le fond **crème** de la charte (`--paper` `#F3F1EA`) partout. Le mode nuit (fond encre) n'est jamais activé de lui-même : le pilote le choisit en haut de « Calques » ou dans Réglages, et l'appareil garde ce choix.

## En vol : nuit, ligne de vol, alertes (validé sur maquette le 19/12/2026)
Maquette avant / après : `apps/app/design-vol.html`.
- **Carte de nuit** (`mapNight.ts`) : les couches gardent leurs couleurs de jour comme référence ; une seule règle inverse clair et sombre en conservant la teinte (bleu = contrôlé, rouge = interdit ou réglementé). Pas de deuxième palette : une nouvelle couche `aerob-`, `asp-`, `apt-`, `act-`, `nav-` ou `spot-` est convertie d'office si elle est déclarée en `#rrggbb`. Textes et limites d'espaces : 4,5:1 minimum sur le sol et l'eau (testé).
- **Images** : le plan IGN (un dessin) est inversé ; photos, relief, cartes importées et VAC sont seulement assombris, jamais recolorés.
- **Ligne de vol** hors de la carte : prochain point, distance, altitude si un point est visé ; sinon vitesse, route, altitude. « GPS PERDU » remplace tout si le signal est perdu.
- **Prudence** : `--caution` pour les symboles, filets et aplats ; `--caution-ink` pour tout texte orange (5,9:1 le jour). États (pastilles du Log, des Espaces) : 14 px minimum.

## Paysage, panneaux et finitions (validé sur maquette le 19/12/2026)
Maquette avant / après : `apps/app/design-panneaux.html`.
- **Téléphone couché** (`LANDSCAPE` dans `App.tsx`, même condition dans `styles.css`) : instruments en colonne à droite (252 px), boutons de carte de 48 px en deux colonnes, fiches ouvertes sur le côté, Docs / Données / Réglages dans « Plus » (aussi sur tablette en portrait, jusqu'à 1020 px).
- **Un seul panneau à la fois** : toute ouverture passe par `closePanels()`. Sur écran large, « Calques » prend la place du panneau Espaces, qui revient à la fermeture.
- **Boutons de carte et fiches** (`mapLayout.ts`) : les boutons remontent au-dessus de la fiche ; si la place manque, la colonne se réduit (centrer et orientation, puis rien), jamais un bouton coupé.
- **Alerte GPS une seule fois** : bannière jusqu'à ce qu'on la touche, puis pastille ; un changement d'état du GPS ramène la bannière. Jamais de disparition automatique.
- **Instruments** : libellés courts sur une ligne ; la référence d'altitude (QNH, BARO, GPS) est sous la valeur et toujours affichée.
- **Bouton indisponible** : neutre, en pointillés, jamais jaune pâle ; dire la raison à côté quand elle n'est pas évidente. Fermer : 48 px. Texte : 12 px minimum. Pas de barre pour un seul onglet.

## Altitude mini et jeux de chiffres (20/12/2026, maquette `apps/app/design-altitude.html`)
- **Z min dans le Log** : rouge si l'altitude prévue est sous la Z min saisie, orange s'il reste moins de 300 ft (JUGÉ) ; toujours un symbole et une phrase en haut du Log en plus de la couleur. Rien sans saisie, rien pour la descente finale vers l'arrivée. Une saisie illisible (« FL030 ») est dite, jamais ignorée en silence.
- **Z min attachée à sa branche** : rangée par ses deux points (pas par numéro) et avec son unité ; une branche nouvelle est annoncée « Z min à saisir » dès que la route en a déjà une. Convertie en arrondissant au-dessus.
- **Deux jeux de chiffres** : glissement horizontal sur la carte (quand elle suit l'avion) ou sur les chiffres, ou appui sur les deux points en bas ; le choix est gardé. Prochain point et altitude ne changent jamais de place, ni les cases de hauteur. Jeu 2 : UTC, heure locale, altitude prévue (et Z min), arrivée.
- **Heure d'arrivée** : distance restante à la vitesse sol du moment ; `---` sous 20 kt.
- Le bouton s'efface quand une fiche est ouverte, et quand le profil est affiché sur un téléphone couché ; le glissement reste possible.

## Moins de texte, la réponse d'abord (maquette `apps/app/design-textes.html`)

- **La réponse en haut** : Espaces, NOTAM, Météo, Carburant et Log commencent par un bloc `Answer` (icône, phrase en gros, une ligne, au plus une action).
- **Jamais de fausse bonne nouvelle** : le vert seulement si tout est vérifié. Altitude manquante → « à vérifier » ou « à compléter » ; rien d'importé → « Aucun NOTAM importé » ; import sans NOTAM pour un terrain → « aucun dans l'import » ; METAR de plus de 90 min ou sans catégorie → pas de vert. La météo annonce le pire (TEMPO et PROB du TAF compris), jamais « VFR sur toute la route ».
- **Météo** (maquette `apps/app/design-meteo.html`, calculs `apps/app/src/wxRoute.ts`) : trois onglets, Ma route / Vents / Terrains. Chaque terrain est jugé à l'heure où on y passe (log de nav, vent compris), 30 min avant et après incluses, avec TEMPO, PROB et évolutions BECMG. Mots : Correct / Limite / Mauvais (repères américains, pas les minima VFR français ; orage, grêle et givrant = Mauvais). Sans prévision, jamais « Correct ». Données de plus de 3 h : tout passe en « Trop ancien ». SIGMET montré seulement s'il touche la route. L'import à la main est dans Données > Fichiers.
- **NOTAM** (maquette `apps/app/design-notam.html`, règles `docs/notam.md`) : chargés tout seuls. Une carte par lieu dans l'ordre du vol, une ligne par NOTAM : titre ajouté par l'app, texte officiel dessous. Ce qui manque est dit (non reçu, trop vieux, vol trop loin) ; au-delà de cinq par lieu, le reste est replié mais compté.
- **Aérodrome touché sur la carte** : six boutons autour du code (Direct, Infos, NOTAM, Route, Météo, VAC). Infos = pistes, fréquences, VAC ; NOTAM et Météo ont chacun leur panneau. Le nombre de NOTAM est sur le bouton. Terrain sans météo : la plus proche (40 NM au plus), avec son nom et sa distance.
- **Explications derrière un ⓘ** (`InfoTip`, bouton de 44 px). Une mise en garde importante garde aussi une trace hors du ⓘ.
- **Source officielle** : une seule ligne en bas (`Source`), avec le lien. L'avertissement de démarrage a un bouton « Ne plus afficher » ; son texte reste dans Réglages › Affichage.
- **Casse normale** pour les boutons, les titres et les noms. Capitales seulement pour les petits titres de section, les étiquettes et les en-têtes de tableau.
- **Chasse fixe** pour les valeurs, codes, fréquences et heures. Les phrases : Plex Sans, 14 px au moins.
- **Points de la route** (`PointList`) : poignée à glisser (ou flèches du clavier), nom sur toute la place, une colonne « Alt. », le reste dans « … ».
- **Haut de page** à chaque changement d'écran ou d'onglet.
- **Crédit des cartes** : 6 s sur la carte au démarrage et au changement de fond (OpenStreetMap exige au moins 5 s), puis dans Calques › Sources des cartes. Pas de ⓘ permanent sur la carte.
- **Avion** : la liste d'abord, sans onglets. Fiche et Centrage apparaissent quand un avion est ouvert ; son immatriculation est le titre et « Retour » ramène à la liste.
- **Chronos** (`ChronoSheet.tsx`) : sur la carte, bouton à côté du crayon et du profil. Le bouton montre le temps quand un chrono tourne ; fermer le panneau n'arrête rien. Plus rien dans « Mes vols ».
- **Mes vols** (bouton Vol, maquette `apps/app/design-carnet.html`, calculs `logbook.ts`) : la page s'ouvre sur le carnet, sans onglets. Chaque durée est écrite en heures et minutes **et en centièmes d'heure**. Temps de vol = décollage → atterrissage, sans le roulage ; les totaux additionnent les minutes entières puis convertissent. L'avion, la route active et le temps prévu sont recopiés dans le vol au décollage. Le prévu n'est comparé au réel que si les deux bouts de la route sont à moins de 5 km du décollage et de l'atterrissage. Simulations et essais au sol : gardés, jamais comptés. Vols non synchronisés (appareil seulement, compris dans la sauvegarde).

## Carte allégée (validée sur maquette le 20/12/2026, `design-carte.html`)

- **Gestes** (`mapGestures.ts`, idée de XCSoar, sans son code GPL) : quand la carte suit l'avion, un doigt vers le haut ou le bas zoome, à gauche ou à droite change les chiffres. Carte déplacée : un doigt la déplace. Deux doigts : zoom sur l'avion, puis carte libre si la main bouge de plus de 40 px. Souris : molette = zoom, glisser = déplacer. Pendant le tracé, la carte ne suit pas l'avion.
- **Boutons cachés** : un appui hors d'un terrain les montre 6 s. Toujours visibles : alertes, nom de la route, chrono qui tourne, « Centrer » (seulement si la carte a quitté l'avion), tracé en cours. Au clavier, la touche Tab les fait apparaître.
- **Vu de loin** (`declutter.ts`) : trois niveaux, seuils aux zooms 6,4 et 7,6. À partir de 7,6 rien n'est retiré. En dessous, des zones sont cachées sans message (retiré le 21/12/2026 à la demande de l'utilisateur) ; les zones traversées par la route restent (sauf les SIV). Seul le dessin change : alertes et fiche du double appui gardent tous les espaces. Réglage « Alléger la carte vue de loin » dans Calques.
- **Suivi de l'avion** : la première position ouvre la carte au zoom 8,5, où aucune zone n'est cachée.
- Échelle en milles nautiques en bas à droite. Mode d'emploi montré une fois, puis depuis Calques › « Revoir les gestes ».

## Page Route en plein écran (validée sur maquette le 20/12/2026, `design-route.html`)

- Tous les onglets de Route (Route, Log, Carburant, NOTAM) prennent l'écran entier, avec la flèche de retour, sur ordinateur comme sur téléphone. « Tracer », « Direct » et « Voir sur la carte » ouvrent la carte.
- **Sauf Espaces et la page d'une route** (page d'une route ajoutée le 21/12/2026) : carte et panneau ensemble. Ordinateur (≥ 1100 px) : carte à gauche, panneau de 600 px à droite. Téléphone et tablette debout : carte en haut (42 %), panneau dessous. Couchés : moitié-moitié. Dans ce panneau, la coupe vient en premier, puis le bilan et la liste.
- **Lien carte → coupe** : une croix marque le centre de la carte. Quand le pilote déplace la carte, le point de la route le plus proche du centre (à moins d'un quart de la carte, 70 px au minimum) devient le curseur de la coupe. À la souris, survoler la route suffit.
- **Lien coupe → carte** : toucher ou glisser sur la coupe amène la carte sur ce point. Le simple survol à la souris ne la déplace que si le point sort de l'écran. Toucher un espace de la liste amène carte et coupe au milieu de sa traversée.
- En ouvrant Espaces, la carte quitte l'avion et se cadre sur la route ; le suivi revient en quittant l'onglet. Le profil en vol (bandeau du bas de la carte) n'est pas montré ici : la coupe le remplace.

## Pages Docs et Données (validées sur maquette le 21/12/2026, `design-docs-donnees.html`)
- **Docs** : la route d'abord (départ, étapes, arrivée, trouvés avec `icaoAt`), documents visibles et « VAC manquante » en pointillés (touche = import). Puis une bande « anciennes éditions » (même terrain, même type, même nom aux chiffres près, `replacedIds` dans `docLibrary.ts`) avec un bouton à confirmation, les 3 documents ouverts récemment (`lim.docs.recent`), tous les autres terrains repliés sur une ligne (code, nom, nombre), et « Général » (sans terrain) replié. La recherche donne une liste à plat. Écran large (≥ 1100 px) : liste à gauche, document à droite, chaque colonne défile seule. Rien n'est supprimé sans confirmation, même une ancienne édition.
- **Données** : bande d'état en tête (à jour / à rafraîchir avec les noms / en cours / échec ; seuil 28 jours) avec le seul bouton jaune « Tout mettre à jour ». Chaque pays tient sur une ligne repliée (état, taille, « Télécharger » ou « Mettre à jour ») et se déplie sur le détail et « Retirer ». Plusieurs pays peuvent être installés ensemble : ils sont réunis partout dans l'app, chacun se met à jour et se retire séparément, la bande d'état nomme le pays en cause, et ce qui manque à un pays par rapport à la France est écrit dans son détail. Puis la météo automatique, les fonds de carte, « Mes fichiers » replié, et en bas Sources et Avancé.
- **Lecteur de document** (`DocReader.tsx`, 21/12/2026) : ouvre en pleine largeur (bouton « Page entière » / « Pleine largeur » pour basculer), toutes les pages à la suite (on descend pour changer de page, « page 3 / 12 » suit le défilement), zoom par deux doigts, Ctrl + molette ou pincement du pavé tactile, double appui (×2,5 / page entière) et boutons − / Page entière / +. Les pages sont redessinées nettes au zoom, seulement près de la zone visible. Nom, type, date, calage et suppression sont derrière « Infos et calage » ; le calage se fait sur la page en cours.
- **Barres de défilement** : encre sur papier, angles vifs, partout (`::-webkit-scrollbar` ; `scrollbar-color` pour Firefox).
- VAC d'Espagne (ENAIRE) : même menu et mêmes gestes que les françaises. Une carte publiée en simple image n'est pas calée : elle se télécharge et se lit dans Docs, le bandeau le dit.
- Une carte calée par l'index du SIA ou d'ENAIRE est toujours rangée en VAC (un type resté sur « Autre » est réparé à l'ouverture de Docs).
- Document ouvert : une seule ligne fine au-dessus (fermer, titre, type et date, « Infos et calage »), et les boutons de zoom posés en bas sur le document : la page prend toute la hauteur.
- Écran large, document ouvert : la ligne de titre « Docs » est masquée, le document commence sous la barre d'outils.
- **Compte** (Réglages, dernier onglet, `AccountPanel.tsx`) : facultatif, jamais proposé ailleurs ni au démarrage. Une étape à la fois : e-mail, code, connecté. Les actions rares (tout déconnecter, supprimer) sont repliées dans « Tes données ». Les réglages reçus d'un autre appareil, thème compris, ne s'appliquent qu'à l'ouverture ou sur « Synchroniser maintenant », jamais en plein vol.
- **Installer l'app** (`InstallScreen.tsx`, `install.ts`, 21/12/2026) : sur téléphone et tablette, dans le navigateur, un écran le propose avant l'app. Bouton jaune « Installer l'app » quand le navigateur le permet (Android), sinon trois étapes écrites (iPhone, iPad). « Continuer sans installer » : redemandé après 30 jours. Jamais dans l'app installée, sur ordinateur, dans l'APK ni sur l'ancienne adresse GitHub. Toujours accessible dans Réglages › Affichage.
- **Position** (`geoPermission.ts`, 21/12/2026) : tant qu'elle n'est pas autorisée, un encadré au milieu de la carte porte le bouton jaune « Activer ma position » (l'appui relance la question du navigateur) et « Continuer sans position ». Si elle reste refusée : panneau avec les réglages à ouvrir selon l'appareil et « Réessayer ». L'app reprend seule au retour des réglages. La toute première demande part toujours de l'appui, jamais du démarrage. Un manque de signal n'est jamais présenté comme un refus.
- **Barre du haut** (21/12/2026, demandé par l'utilisateur) : boutons à parts égales sur toute la largeur, sans séparateur ni trou, page en cours en noir. Premier bouton : « Carte » (remplace « Direct »). Téléphone : Carte, Route, Météo, Vol, Plus, icône au-dessus du texte. « Direct vers… » s'ouvre en touchant la case « Prochain » en bas de la carte ; le menu d'un aérodrome garde aussi son « Direct ».
- **Réglages** (`SettingRows.tsx`, 21/12/2026) : colonne centrée de 760 px au plus, un cadre par groupe, une ligne par réglage, choix à parts égales alignés sur la même colonne (sous le nom sur téléphone). Tout nouveau réglage passe par `SetGroup` et `SetRow`.
- Chiffres du bas : on dit « Page 1/2 », jamais « Chiffres 1/2 ».
- **Tracer une route** (21/12/2026) : la page d'une route garde la carte visible (même partage qu'Espaces). « Tracer » réduit le panneau à sa ligne de titre et pose les points au toucher ; « Terminer » le rouvre. Le bouton flèche de la ligne de titre réduit ou agrandit le panneau à tout moment.

## Informations de vol sans équivoque (22/12/2026, après `AUDIT.md`)
- **Activer une route** : indisponible sous deux points (`MIN_ROUTE_POINTS`), partout, avec la raison écrite. Une route vide ne remplace jamais la route suivie.
- **Ronds numérotés** : réservés aux points de la route. Devant l'avion, des traits en travers avec « 1 min », « 2 min », « 5 min » (`vectorLabels`, `vectorLabelOffset`) ; une étiquette qui en toucherait une autre est retirée, son trait reste. Rien pendant le tracé.
- **Temps restant** : « 23 min », « 1 h 05 », jamais « 22:44 » (`formatTimeToGo`). Le format avec deux-points est réservé aux heures sur la carte.
- **VAC d'un terrain** : « Télécharger la VAC » si elle est publiée, « Aucune VAC » seulement si la liste lue ne la contient pas, « Chercher la VAC » si la liste n'est pas lue. Dans Docs, la ligne d'un terrain de la route la télécharge aussi.
- **Carburant** : rien d'embarqué ou pas de réservoir = « À compléter » en orange, avec le minimum nécessaire. Jamais « insuffisant » ni « 0:00 » sans saisie.
- **Rien de collé** : au moins 8 px entre deux cadres, et entre un texte et un cadre (4 px entre un intitulé et son champ, 2 px dans le log). Les sections repliables (`.foldsec`), `.windbox` et le volet Calques l'appliquent d'office. Une case à cocher (`.tgl`) va toujours dans un groupe `.tgls`.
