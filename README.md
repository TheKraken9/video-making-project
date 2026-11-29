# 🎬 Monteur Vidéo

Petite application web pour retoucher une vidéo :

- **Format / recadrage** : 9:16 vertical (export 1080×1920), 1:1 (1080×1080) ou 4:5 (1080×1350). Deux modes : **Recadrer** (le cadre se déplace à gauche/droite ou haut/bas) ou **Fond flouté** (toute la vidéo reste visible, centrée sur un fond fait d'elle-même, agrandie, floutée et assombrie). L'aperçu montre exactement l'image exportée. Les textes et les zones se placent sur l'image recadrée, et l'aperçu signale un texte qui dépasse.
- **Montage** : vitesse de la vidéo (×0,25 à ×4, le son garde sa hauteur) et coupe du début et de la fin. Tous les éléments (textes, zones, bips, saturation) se placent sur la timeline de la vidéo finale.
- **Musique de fond** : volume, vitesse (×0,25 à ×4), extrait coupé (début et fin dans le morceau), répétition de l'extrait, fondu de fin, mixée avec le son d'origine (réglable).
- **Textes** comme dans CapCut / Messenger : déplacement à la souris avec aimantation au centre, poignées pour **agrandir/réduire** et **faire pivoter** directement sur la vidéo, barre d'outils rapide (couleurs, A−/A+, gras, italique, centrer, dupliquer). Dans le panneau : 8 styles prêts à l'emploi, 8 polices, couleur libre, alignement, position en grille 3×3, **rotation**, **inclinaison**, contour coloré, fond (rectangle ou bulle, couleur et opacité), ombre, opacité. Les emojis sont pris en charge.
- **Filtres** : 37 filtres en 7 catégories (Naturel, Chaud, Froid, Rétro, Noir & blanc, Cinéma, Artistique), avec vignettes de l'image en cours et **intensité 0-100 %**. Plus **12 réglages manuels** qui s'ajoutent au filtre : exposition, luminosité, contraste, délavé, saturation, température, teinte, rotation des couleurs, vignette, grain, netteté, flou. L'aperçu (filtres SVG) utilise exactement les mêmes calculs que l'export (table de couleurs `lut3d`, `unsharp`, `gblur`, vignette `geq`, `noise`).
- **Phrases au hasard** : importe un fichier `.txt` (une phrase par ligne, `\n` pour un retour à la ligne), puis un bouton place une phrase tirée au hasard sur la vidéo. La liste reste enregistrée dans le navigateur.
- **Saturation de la vidéo** : effet appliqué à toute l'image (sur toute la durée ou une période choisie). Les couleurs sont poussées jusqu'à l'écrêtage, les blancs sont brûlés, mais le contenu reste visible. L'intensité va de 1 à 10. Le rendu passe par une table de couleurs 3D (`lut3d`) calculée avec la même formule que l'aperçu du navigateur (`brightness` → `contrast` → `saturate`), donc l'export correspond à ce qu'on voit.
- **Zones (optionnel)** : rectangles dessinés sur la vidéo, en saturation, flou, pixellisation ou noir, chacun sur sa période. Les textes sont ajoutés en dernier et restent nets.
- **Censure du son** : passages remplacés par un **bip** ou du **silence**.
- **Nouvelle empreinte numérique** : chaque export est réencodé (H.264/AAC), les métadonnées d'origine sont supprimées et un identifiant unique est inscrit. L'empreinte SHA-256 d'origine et la nouvelle sont affichées après l'export.
- **Timeline interactive** (façon OBS / CapCut) : pistes Vidéo, Textes, Musique, Censure, Bips. On glisse un bloc pour le déplacer et on tire ses bords pour changer son début et sa fin, avec aimantation sur la tête de lecture et les autres blocs. Les blocs qui se chevauchent s'empilent sur plusieurs lignes. **✂ Couper** (touche S) découpe la vidéo à la tête de lecture, et un morceau sélectionné se supprime avec 🗑 ou Suppr : la suite se recolle. Rogner un morceau l'allonge ou le raccourcit, et les autres blocs restent calés sur le contenu. La musique peut commencer et finir n'importe où.
- **Thème clair / sombre / auto** (suit le système), mémorisé dans le navigateur.
- **Mise en page fixe** : la vidéo et la timeline restent toujours visibles, seul le panneau de réglages de droite défile.
- Aperçu en direct dans le navigateur (zones censurées, textes, musique, bips), timeline, raccourcis clavier. Fonctionne aussi sur mobile.

## Stack

| Partie | Techno |
| --- | --- |
| Interface | React 19 + TypeScript, Vite |
| API | Node.js (≥ 20) + Express 5, Multer pour l'envoi de fichiers |
| Rendu | FFmpeg (`filter_complex` : `lut3d`, `overlay`, `boxblur`, `scale`, `drawbox`, `drawtext`, `amix`, `sine`…) |

## Prérequis

- Node.js 20 ou plus
- **FFmpeg** et **ffprobe** dans le `PATH` (ou via `FFMPEG_PATH` / `FFPROBE_PATH`)
  - Windows : `winget install ffmpeg`
  - macOS : `brew install ffmpeg`
  - Linux : `sudo apt install ffmpeg`

## Démarrer

```bash
npm install
```

```bash
npm run dev
```

Ouvre http://localhost:5173 (l'API tourne sur le port 3001).

En production :

```bash
npm run build
```

```bash
npm start
```

Tout est alors servi sur http://localhost:3001.

## Application de bureau (à donner à un client)

L'application peut être livrée comme un logiciel normal, qui tourne **entièrement sur l'ordinateur du client** :
FFmpeg, le serveur et les polices sont inclus, il n'y a rien d'autre à installer et aucune vidéo ne quitte la machine.

| Système | Fichier | Installation |
| --- | --- | --- |
| Windows | `Monteur Vidéo Setup x.y.z.exe` | double-clic, suivant, suivant (raccourci sur le bureau) |
| Windows | `Monteur Vidéo-x.y.z-portable.exe` | aucune installation : on lance directement le fichier |
| macOS | `Monteur Vidéo-x.y.z.dmg` | glisser l'application dans Applications |
| Linux | `Monteur Vidéo-x.y.z.AppImage` | rendre exécutable puis double-clic |

**Obtenir les installateurs** : la GitHub Action `.github/workflows/desktop.yml` les construit sur Windows, macOS et Linux
à chaque push (onglet *Actions* → dernière exécution → *Artifacts*). Pour publier une version téléchargeable :

```bash
git tag v0.1.0
```

```bash
git push origin v0.1.0
```

Les fichiers apparaissent alors dans les *Releases* du dépôt.

### Mises à jour automatiques

Une fois l'application installée chez le client, **tes modifications lui arrivent toutes seules** :

1. Tu modifies le code et tu le pousses comme d'habitude.
2. Quand tu veux livrer, tu publies une version (le dépôt doit être propre, tout est commité) :

   ```bash
   npm run release:patch
   ```

   Cette commande passe la version de `0.1.0` à `0.1.1`, crée le commit et le tag `v0.1.1`, puis pousse le tout.
   Pour une version plus importante : `npm run release:minor` (0.2.0) ou `npm run release:major` (1.0.0).
3. GitHub construit les installateurs (~10 min) et les publie dans les *Releases*.
4. Chez le client, l'application vérifie au démarrage (puis toutes les 6 h) s'il existe une nouvelle version,
   la télécharge en arrière-plan et propose **« Redémarrer maintenant »**. Sinon, elle s'installe à la fermeture.
   Le menu *Aide → Vérifier les mises à jour* permet aussi de vérifier à la main.

| Installation | Mise à jour |
| --- | --- |
| Windows, installateur `monteur-video-setup-x.y.z.exe` | automatique |
| Linux, `monteur-video-x.y.z.AppImage` | automatique |
| Windows, version portable | message « Nouvelle version disponible » + lien de téléchargement |
| macOS (application non signée) | message « Nouvelle version disponible » + lien de téléchargement |

Sur macOS, la mise à jour automatique exige une application signée et notarisée (compte Apple Developer, 99 $/an).

**Construire soi-même** (sur le système visé : chaque système embarque son propre FFmpeg) :

```bash
npm run dist
```

Tester l'application de bureau sans créer d'installateur :

```bash
npm run desktop
```

À savoir :
- **Installateurs non signés** : Windows peut afficher « Windows a protégé votre ordinateur » (cliquer sur *Informations complémentaires* → *Exécuter quand même*). Sur macOS : clic droit → *Ouvrir* la première fois. Un certificat de signature (payant) supprime ces avertissements.
- **Données** : les vidéos envoyées et les exports sont rangés dans le dossier de l'application (`%APPDATA%\Monteur Video` sous Windows, `~/Library/Application Support/Monteur Video` sous macOS, `~/.config/Monteur Video` sous Linux) et supprimés après 24 h.
- **Licence de FFmpeg** : FFmpeg est distribué sous licence GPL. Si tu redistribues l'application, joins sa licence (fournie dans `ffmpeg-static`).

## Tests

```bash
npm test
```

Il y a des tests unitaires sur la validation et la construction de la commande FFmpeg, ainsi qu'un test d'intégration qui envoie une vidéo à l'API, lance un vrai rendu complet (musique, texte, saturation, flou, pixellisation, bip) et vérifie le fichier obtenu.

## Configuration

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PORT` | `3001` | Port de l'API |
| `DATA_DIR` | `./data` | Dossier des fichiers envoyés et des exports (supprimés après 24 h) |
| `FFMPEG_PATH` / `FFPROBE_PATH` | `ffmpeg` / `ffprobe` | Chemins des binaires |

## Organisation

```
server/
  app.js            routes HTTP (envoi, rendu, téléchargement, nettoyage)
  buildCommand.js   construction de la commande FFmpeg (module pur, testé)
  frame.js          recadrage : zone gardée et taille de sortie
  saturation.js     effet saturé (paramètres + table de couleurs .cube)
  validate.js       validation / bornage du projet envoyé par le client
  jobs.js           file de rendus avec progression
  media.js          ffprobe, police, SHA-256
web/src/
  textRender.ts     dessin des textes (aperçu ET export : même code)
  App.tsx           état du projet, raccourcis
  components/       aperçu, canvas de censure, timeline, panneaux
  usePreviewAudio.ts  aperçu audio (musique synchronisée, bips)
shared/filters.js   filtres couleur : CSS pour l'aperçu, table .cube pour FFmpeg
test/               tests node:test
```

## Limites connues

- Les textes sont dessinés par le navigateur et envoyés en images PNG transparentes : l'export est identique à l'aperçu (polices, rotation, emojis).
- Les zones de censure sont fixes (pas de suivi automatique d'un visage en mouvement) : pour un sujet qui bouge, on enchaîne plusieurs zones sur des plages de temps successives.
- Un seul rendu à la fois ; les autres attendent dans la file.

### Banques de publications JSON

Dans l’onglet **Textes**, importe un ou plusieurs fichiers JSON sous **Banques
combinatoires JSON**. Un objet de tableaux forme une banque. Un objet de banques
nommées permet de proposer plusieurs formats dans un même fichier. Chaque
combinaison choisit un fragment par catégorie. En l’absence de modèle, les
fragments sont joints par des espaces dans l’ordre des catégories.

Pour conserver une mise en forme spécifique, déclare `categories` et un modèle
`template` qui référence chaque catégorie avec `{{nom}}` :

```json
{
  "Vidéo": {
    "categories": {
      "intros": ["Une idée à tester", "Prêt à commencer ?"],
      "ligne": ["Filmer en lumière naturelle", "Choisir un fond uni"]
    },
    "template": "{{intros}}\n\n> {{ligne}}"
  }
}
```

Choisis le parcours aléatoire ou séquentiel avant la première génération.
L’insertion et l’export partagent le parcours de chaque banque pendant la
session. Le fichier TXT exporté contient une publication par ligne. Les retours
à la ligne internes sont encodés en `\n`, comme dans l’import TXT existant.
