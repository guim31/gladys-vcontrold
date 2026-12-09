# Viessmann vcontrold

Lit votre **chaudière Viessmann** en local, sans le cloud Viessmann, via [vcontrold](https://github.com/openv/vcontrold)
(projet openv) et un adaptateur **Optolink** : températures extérieure, chaudière, départ et eau chaude, état, heures
et démarrages du brûleur, mode de fonctionnement, consignes eau chaude et ambiante. Les consignes se règlent depuis
Gladys une fois que vous l'autorisez. Toute autre commande de lecture de votre `vito.xml` peut s'ajouter.

> **Développée sans le matériel : vos retours sont les bienvenus.** L'intégration a été testée contre un vrai
> vcontrold, compilé depuis ses sources et relié au simulateur de chaudière du projet openv, pas contre une chaudière.
> S'il manque quelque chose ou si une valeur est fausse chez vous, ouvrez une issue sur GitHub.
>
> Cette intégration n'est pas affiliée à Viessmann. Pour le cloud Viessmann (ViCare), voyez plutôt l'intégration
> `gladys-viessmann`.

## Prérequis

- Une chaudière Viessmann à régulation Vitotronic et son port **Optolink** (le port infrarouge de la façade).
- Un **adaptateur Optolink** (USB ou série) sur un ordinateur proche de la chaudière, souvent un Raspberry Pi.
- **vcontrold** installé et lancé sur cet ordinateur, avec le `vcontrold.xml` et le `vito.xml` de votre chaudière (ID
  d'appareil, commandes). Le [wiki openv](https://github.com/openv/openv/wiki) explique l'installation.
- Gladys **5.1** ou plus récent, sur une machine qui joint l'ordinateur de vcontrold sur le port TCP 3002.

Vérifiez d'abord vcontrold, depuis n'importe quel ordinateur du réseau : `telnet <adresse> 3002`, puis tapez
`getTempA`. Une température comme `12.500000 Grad Celsius` veut dire que tout est prêt. Par défaut vcontrold écoute sur
toutes les interfaces ; si votre `vcontrold.xml` contient `<listen>localhost</listen>`, retirez-le (ou mettez l'adresse
de la carte réseau) pour que Gladys puisse se connecter.

## Configuration

1. Installez l'intégration (Intégrations → Installer depuis GitHub, adresse
   `https://github.com/guim31/gladys-vcontrold`).
2. Dans son onglet **Configuration**, renseignez :
   - **Adresse de vcontrold** : adresse IP ou nom de l'ordinateur où tourne vcontrold ;
   - **Port** : 3002, sauf indication contraire de votre `vcontrold.xml` ;
   - **Intervalle de rafraîchissement** : 2 minutes par défaut (1 à 60) ;
   - **Lire les valeurs usuelles** : activé par défaut (voir le tableau ci-dessous) ;
   - **Commandes supplémentaires** : autres commandes de lecture de votre `vito.xml`, séparées par des virgules
     (`getTempAbgas, getVolStrom`) ;
   - **Autoriser la modification des consignes** : désactivé par défaut ;
   - **Langue des noms et des textes** : français par défaut.
3. Cliquez sur **Tester la connexion** : la réponse donne le modèle de chaudière, le nombre de commandes de lecture et
   la température extérieure. **Lister les commandes** affiche les commandes de lecture de votre chaudière (toutes
   dans les journaux de l'intégration).
4. Dans l'onglet **Découverte**, ajoutez la chaudière à Gladys.

## Appareils

Un appareil, la chaudière, nommé d'après le modèle que donne vcontrold (`Viessmann V200KW2`). Chaque fonctionnalité
n'existe que si votre `vito.xml` contient l'une de ses commandes, essayées dans cet ordre :

| Fonctionnalité         | Commandes vcontrold                                                      | Type Gladys                               |
| ---------------------- | ------------------------------------------------------------------------ | ----------------------------------------- |
| Température extérieure | `getTempA`, `getTempAtp`, `getTempAged`                                  | Température (°C)                          |
| Température chaudière  | `getTempKist`, `getTempKtp`                                              | Température (°C)                          |
| Température de départ  | `getTempVListM1`, `getTempVListM2`, `getTempVList`                       | Température (°C)                          |
| Température eau chaude | `getTempWWist`, `getTempStp`                                             | Température (°C)                          |
| Brûleur                | `getBrennerStatus`                                                       | Marche/arrêt (au-dessus de 0 : en marche) |
| Heures de brûleur      | `getBrennerStunden1`, `getBrennerStunden`                                | Durée (heures)                            |
| Démarrages du brûleur  | `getBrennerStarts`                                                       | Compteur                                  |
| Mode de fonctionnement | `getBetriebArtM1`, `getBetriebArt`, `getBetriebsart`, `getBetriebsArtM1` | Texte                                     |
| Consigne eau chaude    | `getTempWWsoll` (écrite par `setTempWWsoll`)                             | Consigne eau chaude (°C)                  |
| Consigne ambiante      | `getTempRaumNorSollM1`, `getTempRaumNorSoll` (écrite par `set…`)         | Consigne de thermostat (°C)               |

Une **commande supplémentaire** devient une fonctionnalité qui porte son nom (`getTempAbgas` → `TempAbgas`), typée par
sa première réponse : température en °C, heures, nombre entier (compteur), ou texte pour tout le reste (`620 l/h`,
`45 %`). Les commandes qui commencent par `set` ne sont jamais lues.

Les valeurs sont lues à chaque intervalle, dans une courte session vcontrold aussitôt fermée, pour que d'autres
programmes (vclient, scripts) puissent utiliser l'Optolink entre deux lectures.

## Modifier les consignes

L'écriture est **désactivée par défaut** : les consignes sont alors en lecture seule. Activez **Autoriser la
modification des consignes**, puis acceptez la **mise à jour** proposée dans l'onglet Découverte : les consignes se
règlent alors depuis l'appareil, les scènes et le widget.

- Eau chaude : **10 à 60 °C**, en degrés entiers. Au-delà de 60 °C, l'eau brûle ; une valeur plus haute se règle sur
  la chaudière.
- Ambiante (normale, circuit de chauffage 1) : **10 à 30 °C**, en degrés entiers.

Chaque valeur est écrite par la commande `set…` de votre `vito.xml`, puis relue : Gladys affiche ce que la chaudière a
gardé. Une valeur hors limites, ou refusée par la chaudière, affiche une erreur et ne change rien.

## Widget

Le widget **Chaudière** montre les températures extérieure, chaudière, eau chaude et de départ, puis si vcontrold
répond, le brûleur, le mode, les heures de brûleur et les consignes. Quand l'écriture est autorisée, deux boutons
baissent ou montent la consigne eau chaude d'un degré ; un réglage du widget les masque.

## Déclencheurs et actions de scène

- **Chaudière injoignable** (déclencheur) : deux lectures de suite ont échoué. La variable `reason` dit pourquoi :
  `vcontrold` (le serveur ne répond pas) ou `optolink` (vcontrold répond mais ne lit pas la chaudière). Un filtre
  permet de n'en garder qu'une.
- **Chaudière à nouveau lisible** (déclencheur) : la chaudière répond de nouveau ; `down_minutes` donne la durée de la
  coupure.
- **Lire une valeur de la chaudière** (action) : lance une commande de lecture de vcontrold (`getTempAbgas`…) et passe
  aux actions suivantes sa `value` (nombre), son `text` (valeur et unité) et son `unit`. Les commandes qui commencent
  par `set`, et celles de vcontrold lui-même (`reload`, `raw`…), sont refusées.

## Exemples de scènes

- Me prévenir quand la chaudière ne se lit plus : déclencheur **Chaudière injoignable**, action « Envoyer un message »
  avec `{{triggerEvent.data.reason}}`.
- Chaque matin, lire `getTempAbgas` avec **Lire une valeur de la chaudière**, puis m'envoyer la température des fumées.
- Pendant les vacances, baisser la consigne eau chaude avec l'action habituelle « Contrôler un appareil » (écriture
  autorisée).

## Dépannage

- **« vcontrold ne répond pas »** : mauvaise adresse ou mauvais port, vcontrold arrêté, un pare-feu, ou vcontrold qui
  n'écoute que sur `localhost`.
- **« Quelque chose répond à cette adresse, mais pas vcontrold »** : le port est celui d'un autre service.
- **« vcontrold répond mais ne lit pas la chaudière »** : l'adaptateur Optolink est débranché ou invisible pour
  vcontrold, ou l'ID d'appareil de `vcontrold.xml` ne correspond pas à la chaudière.
- **Une fonctionnalité manque** : votre `vito.xml` nomme la commande autrement. Utilisez **Lister les commandes**, puis
  ajoutez-la aux **Commandes supplémentaires**.
- Les journaux de l'intégration disent quelle commande échoue, une fois, puis quand elle répond de nouveau.

## Limites

- Un serveur vcontrold, donc une chaudière, par intégration.
- Les noms des commandes et leurs unités viennent de votre `vito.xml` : l'intégration s'appuie sur les noms usuels des
  exemples openv.
- Seules la consigne eau chaude et la consigne ambiante normale du circuit 1 s'écrivent ; le reste est en lecture
  seule.
- Développée sans le matériel : testée contre le vrai vcontrold et son simulateur, pas contre une chaudière.
