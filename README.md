# Fieldwork — English

Application personnelle d'apprentissage de l'anglais (général, finance, audit, fraude), conçue pour iPhone.
C'est une application web progressive (PWA) : elle s'installe depuis Safari, fonctionne hors connexion et
garde toute la progression sur le téléphone.

## Installer sur l'iPhone

1. Ouvrir l'adresse GitHub Pages de l'application dans **Safari**.
2. Bouton **Partager** › **Sur l'écran d'accueil** › **Ajouter**.
3. Ouvrir Fieldwork depuis l'icône. Après la première ouverture, tout fonctionne hors connexion.
4. Pour une meilleure voix : Réglages › Accessibilité › Contenu énoncé › Voix › Anglais › télécharger une voix « Améliorée ».

## Sauvegarde

La progression est enregistrée sur le téléphone après chaque réponse. Pense à **exporter** régulièrement
(Progrès › Réglages › Exporter) vers iCloud Drive : un iPhone perdu sans export = progression perdue.

## Ce que contient la V1

- Moteur de répétition espacée **FSRS-5** (`js/fsrs.js`) et composition automatique des séances par durée (3 à 30 min).
- **Planning** quotidien : tâches impératives, pointage automatique, report des tâches non pointées au lendemain,
  allègement automatique quand les reports s'accumulent (`js/planning.js`).
- Exercices : découverte, flashcards dans les deux sens, écoute, construction de phrases, QCM (mode transports),
  révision calme du soir, mains libres, shadowing avec enregistrement.
- **Loupe d'enquête** : appui long sur un mot anglais pour l'examiner (`js/loupe.js`), et loupe à promener sur les pièces des missions.
- 2 missions : *The Suspicious Invoice* (forensic) et *Dinner for two* (général).
- 356 éléments : 196 mots, 68 expressions, 92 termes finance/audit/fraude. Statut « brouillon » : à relire.
- Tableaux de bord général et professionnel, centre des erreurs, bibliothèque, Career Accelerator, export/import.

## Limites connues

- La reconnaissance vocale n'est pas disponible dans les web apps installées sur iPhone : l'oral se travaille
  par enregistrement et réécoute, sans note automatique.
- L'audio utilise les voix de l'iPhone (synthèse vocale) ; en mode mains libres, garde l'écran allumé.
- Pas de notifications (choix de la V1).

## Développement

```bash
npm test                                  # tests unitaires du moteur et du planning (Node 18+)
python3 -m http.server 8080               # servir l'app en local
node tests/smoke.e2e.cjs                  # test de bout en bout sur iPhone émulé (Playwright)
pip install wordfreq && python3 tools/build_content.py   # régénérer data/content.json depuis tools/src/
```

Le contenu se modifie dans `tools/src/*.txt` (un élément par ligne), puis `tools/build_content.py`.
Après une modification, incrémenter `VERSION` dans `sw.js` pour que l'iPhone récupère la nouvelle version.

## Sources et licences

- Fréquences : [wordfreq](https://github.com/rspeer/wordfreq) (R. Speer), données sous CC BY-SA 4.0, incluant SUBTLEX.
- Domaines du lexique fraude inspirés du plan de l'examen CFE 2026 de l'ACFE. Aucune question ni contenu officiel reproduit.
- Algorithme FSRS : [open-spaced-repetition](https://github.com/open-spaced-repetition).
- Sélection du vocabulaire, traductions et exemples : rédigés pour Fieldwork.
