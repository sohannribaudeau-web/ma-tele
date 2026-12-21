# Ma Télé

Une application Windows légère qui réunit Netflix, Disney+, YouTube, Crunchyroll, NOVO19 et d'autres
plateformes sur un seul écran : favoris, recherche commune, films au cinéma, refus automatique des
cookies et bloqueur de pub.

## Installer

Télécharge `ma_tele_installer.exe` dans la dernière version (« Releases »), puis ouvre-le.
Windows 10 ou 11, 64 bits. Pas besoin d'être administrateur.

L'application n'est pas signée : Windows peut afficher « Windows a protégé votre ordinateur ».
Elle se met ensuite à jour toute seule, à la fermeture.

Il faut un abonnement pour regarder les plateformes payantes. Les connexions restent sur ton PC.

## Publier une mise à jour

```powershell
.\publier.ps1 1.1.0 "Ce qui change"
```

Le script vérifie que tout compile, puis envoie le code. GitHub fabrique l'installateur et le publie.

## Le code

| Dossier | Contenu |
|---|---|
| `app/ui` | L'interface (HTML, CSS, JavaScript). Les plateformes sont dans `plateformes.js`. |
| `src` | La fenêtre, les mises à jour et l'installateur (C#). |
| `app/bloqueur` | uBlock Origin, non modifié. |

`.\compiler.ps1` compile l'application avec le compilateur déjà présent dans Windows.

## Composants tiers

- [uBlock Origin](https://github.com/gorhill/uBlock) 1.78.0, licence GPLv3 (`app/bloqueur/LICENSE.txt`)
- [Microsoft WebView2](https://developer.microsoft.com/microsoft-edge/webview2/), licence dans `app/licences`
- Les titres, affiches et disponibilités viennent de [JustWatch](https://www.justwatch.com)

Projet indépendant, sans lien avec les plateformes citées. Les marques appartiennent à leurs propriétaires.
