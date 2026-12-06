# Capteurs Home Assistant

Affiche en permanence sur le miroir jusqu’à quatre capteurs de Home Assistant (température, humidité, état d’un appareil…), choisis dans la liste des entités de la maison.

## Réglages

1. **Jeton** : dans Home Assistant, profil → onglet **Sécurité** → **Jetons d’accès longue durée** → créer un jeton, puis le coller dans la carte du module (ou dans **Clés et accès → Clés et jetons**). Variable `.env` : `CORNELIUS_CAPTEURS_HA_TOKEN`.
2. **Ajouter une source**, puis :
   - **Adresse Home Assistant** : `http://127.0.0.1:8123` quand Cornelius tourne sur la box Home Assistant, sinon l’adresse locale de Home Assistant (`http://192.168.x.x:8123`).
   - **Capteur principal (en grand)** : taper quelques lettres (« thermo », « salon »), **Chercher**, puis choisir l’entité.
   - **Ligne 1 à 3** : capteurs affichés sous la valeur principale (facultatifs).
3. Activer **Afficher en permanence sur le miroir** sur la source.

## Ce qui est affiché

- La valeur du capteur principal en grand (« 21,2 °C »), son nom dessous ;
- une ligne par capteur supplémentaire (« Thermomètre Humidité 58,7 % ») ;
- les états courants traduits : allumé, éteint, ouvert, fermé, indisponible…

Les relevés sont relus toutes les minutes. À la voix : « Cornelius, quelle température fait-il ? ».

## Limites

- Lecture seule : le module ne commande rien.
- Quatre capteurs par source ; créer plusieurs sources pour plus de tuiles (quatre tuiles au plus sur le miroir).
