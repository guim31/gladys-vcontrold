// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface. German says "du", Spanish says "usted" (maintainer's choice), the
// vocabulary follows the Gladys front (front/src/config/i18n): hot water is
// "Eau chaude" in French, "Warmwasser" in German, "Agua caliente" in Spanish.
//
// Gladys tells an integration of type `device` nothing about the user's
// language: the `language` config field picks it (French by default). The
// feature names are frozen when the device is added to Gladys.
// -----------------------------------------------------------------------------

/** Picks the text of a language, English when it is missing. */
export const pick = (texts, language) => texts[language] ?? texts.en;

/** Renders a template table ({ en: (…) => string, … }) into a multi-language object. */
export const render = (templates, ...args) =>
  Object.fromEntries(Object.entries(templates).map(([code, fn]) => [code, fn(...args)]));

/** Feature names, by role key (≤ 40 characters). */
export const FEATURE_NAMES = {
  en: {
    outdoor_temperature: 'Outdoor temperature',
    boiler_temperature: 'Boiler temperature',
    supply_temperature: 'Supply temperature',
    hot_water_temperature: 'Hot water temperature',
    burner: 'Burner',
    burner_hours: 'Burner hours',
    burner_starts: 'Burner starts',
    operating_mode: 'Operating mode',
    hot_water_setpoint: 'Hot water setpoint',
    room_setpoint: 'Room setpoint',
  },
  fr: {
    outdoor_temperature: 'Température extérieure',
    boiler_temperature: 'Température chaudière',
    supply_temperature: 'Température de départ',
    hot_water_temperature: 'Température eau chaude',
    burner: 'Brûleur',
    burner_hours: 'Heures de brûleur',
    burner_starts: 'Démarrages du brûleur',
    operating_mode: 'Mode de fonctionnement',
    hot_water_setpoint: 'Consigne eau chaude',
    room_setpoint: 'Consigne ambiante',
  },
  de: {
    outdoor_temperature: 'Außentemperatur',
    boiler_temperature: 'Kesseltemperatur',
    supply_temperature: 'Vorlauftemperatur',
    hot_water_temperature: 'Warmwassertemperatur',
    burner: 'Brenner',
    burner_hours: 'Brennerstunden',
    burner_starts: 'Brennerstarts',
    operating_mode: 'Betriebsart',
    hot_water_setpoint: 'Warmwasser-Sollwert',
    room_setpoint: 'Raumsollwert',
  },
  es: {
    outdoor_temperature: 'Temperatura exterior',
    boiler_temperature: 'Temperatura de la caldera',
    supply_temperature: 'Temperatura de impulsión',
    hot_water_temperature: 'Temperatura del agua caliente',
    burner: 'Quemador',
    burner_hours: 'Horas del quemador',
    burner_starts: 'Arranques del quemador',
    operating_mode: 'Modo de funcionamiento',
    hot_water_setpoint: 'Consigna de agua caliente',
    room_setpoint: 'Consigna ambiente',
  },
};

/**
 * Operating modes: the texts of the openv vito.xml enumerations (lower case)
 * and of the community files, to one code each. Any other text is shown as is.
 */
export const MODE_ALIASES = {
  ww: 'hot_water',
  'nur ww': 'hot_water',
  'nur warmwasser': 'hot_water',
  red: 'reduced',
  reduziert: 'reduced',
  'dauernd reduziert': 'reduced',
  norm: 'normal',
  normal: 'normal',
  'dauernd normal': 'normal',
  'h+ww': 'heating_hot_water',
  'heizen und ww': 'heating_hot_water',
  'heizen + ww': 'heating_hot_water',
  'heizen und warmwasser': 'heating_hot_water',
  'h+ww fs': 'heating_hot_water_external',
  'heizen + ww fs': 'heating_hot_water_external',
  abschalt: 'off',
  abschaltbetrieb: 'off',
  'abschalt. fs': 'off_external',
};

/** Operating mode texts (≤ 40 characters). */
export const MODE_TEXTS = {
  en: {
    hot_water: 'Hot water only',
    reduced: 'Reduced',
    normal: 'Normal',
    heating_hot_water: 'Heating and hot water',
    heating_hot_water_external: 'Heating and hot water (external)',
    off: 'Standby',
    off_external: 'Standby (external)',
  },
  fr: {
    hot_water: 'Eau chaude seule',
    reduced: 'Réduit',
    normal: 'Normal',
    heating_hot_water: 'Chauffage et eau chaude',
    heating_hot_water_external: 'Chauffage et eau chaude (externe)',
    off: 'Veille',
    off_external: 'Veille (externe)',
  },
  de: {
    hot_water: 'Nur Warmwasser',
    reduced: 'Reduziert',
    normal: 'Normal',
    heating_hot_water: 'Heizen und Warmwasser',
    heating_hot_water_external: 'Heizen und Warmwasser (extern)',
    off: 'Abschaltbetrieb',
    off_external: 'Abschaltbetrieb (extern)',
  },
  es: {
    hot_water: 'Solo agua caliente',
    reduced: 'Reducido',
    normal: 'Normal',
    heating_hot_water: 'Calefacción y agua caliente',
    heating_hot_water_external: 'Calefacción y agua caliente (externo)',
    off: 'En espera',
    off_external: 'En espera (externo)',
  },
};

/** Short texts of the widget (≤ 24 characters). */
export const TEXT = {
  outdoor: { en: 'Outdoor', fr: 'Extérieur', de: 'Außen', es: 'Exterior' },
  boiler: { en: 'Boiler', fr: 'Chaudière', de: 'Kessel', es: 'Caldera' },
  supply: { en: 'Supply', fr: 'Départ', de: 'Vorlauf', es: 'Impulsión' },
  hotWater: { en: 'Hot water', fr: 'Eau chaude', de: 'Warmwasser', es: 'Agua caliente' },
  connection: { en: 'vcontrold', fr: 'vcontrold', de: 'vcontrold', es: 'vcontrold' },
  online: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  offline: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
  burner: { en: 'Burner', fr: 'Brûleur', de: 'Brenner', es: 'Quemador' },
  on: { en: 'On', fr: 'En marche', de: 'An', es: 'Encendido' },
  off: { en: 'Off', fr: 'Arrêté', de: 'Aus', es: 'Apagado' },
  mode: { en: 'Mode', fr: 'Mode', de: 'Betriebsart', es: 'Modo' },
  hours: { en: 'Burner hours', fr: 'Heures brûleur', de: 'Brennerstunden', es: 'Horas quemador' },
  hotWaterSetpoint: {
    en: 'Hot water setpoint',
    fr: 'Consigne eau chaude',
    de: 'Warmwasser-Soll',
    es: 'Consigna agua caliente',
  },
  roomSetpoint: {
    en: 'Room setpoint',
    fr: 'Consigne ambiante',
    de: 'Raum-Soll',
    es: 'Consigna ambiente',
  },
  setpointDown: {
    en: 'Hot water −1 °C',
    fr: 'Eau chaude −1 °C',
    de: 'Warmwasser −1 °C',
    es: 'Agua caliente −1 °C',
  },
  setpointUp: {
    en: 'Hot water +1 °C',
    fr: 'Eau chaude +1 °C',
    de: 'Warmwasser +1 °C',
    es: 'Agua caliente +1 °C',
  },
};

/** Messages: connection status, action results and refusals (≤ 200 characters). */
export const MESSAGES = {
  notConfigured: {
    en: 'Enter the address of your vcontrold server in the configuration.',
    fr: "Indiquez l'adresse de votre serveur vcontrold dans la configuration.",
    de: 'Gib die Adresse deines vcontrold-Servers in der Konfiguration ein.',
    es: 'Indique la dirección de su servidor vcontrold en la configuración.',
  },
  unreachable: {
    en: 'vcontrold does not answer: check the address, the port and that vcontrold is running.',
    fr: "vcontrold ne répond pas : vérifiez l'adresse, le port et que vcontrold tourne.",
    de: 'vcontrold antwortet nicht: prüfe Adresse, Port und ob vcontrold läuft.',
    es: 'vcontrold no responde: compruebe la dirección, el puerto y que vcontrold esté en marcha.',
  },
  notVcontrold: {
    en: 'Something answers at this address, but not vcontrold: check the port (3002 by default).',
    fr: 'Quelque chose répond à cette adresse, mais pas vcontrold : vérifiez le port (3002 par défaut).',
    de: 'Unter dieser Adresse antwortet etwas, aber nicht vcontrold: prüfe den Port (Standard 3002).',
    es: 'Algo responde en esta dirección, pero no vcontrold: compruebe el puerto (3002 por defecto).',
  },
  optolink: {
    en: 'vcontrold answers but cannot read the boiler: check the Optolink adapter and the device ID of vcontrold.xml.',
    fr: "vcontrold répond mais ne lit pas la chaudière : vérifiez l'adaptateur Optolink et l'ID d'appareil de vcontrold.xml.",
    de: 'vcontrold antwortet, liest aber den Kessel nicht: prüfe den Optolink-Adapter und die Geräte-ID in vcontrold.xml.',
    es: 'vcontrold responde pero no lee la caldera: compruebe el adaptador Optolink y el ID de equipo de vcontrold.xml.',
  },
  noCommands: {
    en: 'vcontrold lists no command for this boiler: check the device ID in vcontrold.xml and vito.xml.',
    fr: "vcontrold ne liste aucune commande pour cette chaudière : vérifiez l'ID d'appareil dans vcontrold.xml et vito.xml.",
    de: 'vcontrold listet keinen Befehl für diesen Kessel: prüfe die Geräte-ID in vcontrold.xml und vito.xml.',
    es: 'vcontrold no lista ningún comando para esta caldera: compruebe el ID de equipo en vcontrold.xml y vito.xml.',
  },
  initFailed: {
    en: 'The integration could not start: see its logs.',
    fr: "L'intégration n'a pas pu démarrer : consultez ses journaux.",
    de: 'Die Integration konnte nicht starten: sieh in ihre Protokolle.',
    es: 'La integración no pudo arrancar: consulte sus registros.',
  },
  writeDisabled: {
    en: 'Writing to the boiler is off: turn on "Allow changing the setpoints" in the configuration.',
    fr: "L'écriture vers la chaudière est désactivée : activez « Autoriser la modification des consignes » dans la configuration.",
    de: 'Schreiben zum Kessel ist aus: aktiviere „Sollwerte ändern erlauben“ in der Konfiguration.',
    es: 'La escritura en la caldera está desactivada: active «Permitir cambiar las consignas» en la configuración.',
  },
  readOnly: {
    en: 'This value cannot be changed from Gladys.',
    fr: 'Cette valeur ne se modifie pas depuis Gladys.',
    de: 'Dieser Wert lässt sich nicht aus Gladys ändern.',
    es: 'Este valor no se puede cambiar desde Gladys.',
  },
  writeFailed: {
    en: 'The boiler did not take the new value: see the logs of the integration.',
    fr: "La chaudière n'a pas pris la nouvelle valeur : consultez les journaux de l'intégration.",
    de: 'Der Kessel hat den neuen Wert nicht übernommen: sieh in die Protokolle der Integration.',
    es: 'La caldera no aceptó el nuevo valor: consulte los registros de la integración.',
  },
  unknownDevice: {
    en: 'Unknown boiler: run a scan in the Discovery tab.',
    fr: "Chaudière inconnue : lancez une recherche dans l'onglet Découverte.",
    de: 'Unbekannter Kessel: starte eine Suche im Tab Erkennung.',
    es: 'Caldera desconocida: inicie una búsqueda en la pestaña Descubrimiento.',
  },
  pickDevice: {
    en: 'Pick the boiler in the settings of this widget.',
    fr: 'Choisissez la chaudière dans les réglages de ce widget.',
    de: 'Wähle den Kessel in den Einstellungen dieses Widgets.',
    es: 'Elija la caldera en los ajustes de este widget.',
  },
  widgetNotReady: {
    en: 'No reading yet: the boiler is read every few minutes.',
    fr: 'Pas encore de lecture : la chaudière est lue toutes les quelques minutes.',
    de: 'Noch keine Messung: der Kessel wird alle paar Minuten gelesen.',
    es: 'Aún no hay lectura: la caldera se lee cada pocos minutos.',
  },
  invalidCommand: {
    en: 'Give the name of a read command, such as getTempAbgas (set… commands are refused).',
    fr: 'Indiquez le nom d’une commande de lecture, comme getTempAbgas (les commandes set… sont refusées).',
    de: 'Gib den Namen eines Lesebefehls an, etwa getTempAbgas (set…-Befehle werden abgelehnt).',
    es: 'Indique el nombre de un comando de lectura, como getTempAbgas (los comandos set… se rechazan).',
  },
  setpointLimit: {
    en: 'The hot water setpoint is already at its limit.',
    fr: 'La consigne eau chaude est déjà à sa limite.',
    de: 'Der Warmwasser-Sollwert ist schon an seiner Grenze.',
    es: 'La consigna de agua caliente ya está en su límite.',
  },
  noSetpoint: {
    en: 'This boiler has no writable hot water setpoint.',
    fr: "Cette chaudière n'a pas de consigne eau chaude modifiable.",
    de: 'Dieser Kessel hat keinen schreibbaren Warmwasser-Sollwert.',
    es: 'Esta caldera no tiene una consigna de agua caliente modificable.',
  },
};

/** Messages with values in them. */
export const TEMPLATES = {
  /** "Test the connection": model, number of read commands, outdoor temperature or null. */
  connectionOk: {
    en: (model, count, outdoor) =>
      `vcontrold answers: ${model}, ${count} read commands${outdoor ? `, outdoor ${outdoor}` : ''}.`,
    fr: (model, count, outdoor) =>
      `vcontrold répond : ${model}, ${count} commandes de lecture${outdoor ? `, extérieur ${outdoor}` : ''}.`,
    de: (model, count, outdoor) =>
      `vcontrold antwortet: ${model}, ${count} Lesebefehle${outdoor ? `, außen ${outdoor}` : ''}.`,
    es: (model, count, outdoor) =>
      `vcontrold responde: ${model}, ${count} comandos de lectura${outdoor ? `, exterior ${outdoor}` : ''}.`,
  },
  /** "List the commands": number, then as many names as fit. */
  commandList: {
    en: (count, names) => `${count} read commands (all in the logs): ${names}`,
    fr: (count, names) => `${count} commandes de lecture (toutes dans les journaux) : ${names}`,
    de: (count, names) => `${count} Lesebefehle (alle in den Protokollen): ${names}`,
    es: (count, names) => `${count} comandos de lectura (todos en los registros): ${names}`,
  },
  unknownCommand: {
    en: (name) => `vcontrold does not know ${name} for this boiler.`,
    fr: (name) => `vcontrold ne connaît pas ${name} pour cette chaudière.`,
    de: (name) => `vcontrold kennt ${name} für diesen Kessel nicht.`,
    es: (name) => `vcontrold no conoce ${name} para esta caldera.`,
  },
  commandFailed: {
    en: (name) => `vcontrold could not read ${name} from the boiler.`,
    fr: (name) => `vcontrold n'a pas pu lire ${name} sur la chaudière.`,
    de: (name) => `vcontrold konnte ${name} nicht vom Kessel lesen.`,
    es: (name) => `vcontrold no pudo leer ${name} de la caldera.`,
  },
  outOfRange: {
    en: (min, max) => `Setpoint refused: from ${min} to ${max} °C, whole degrees.`,
    fr: (min, max) => `Consigne refusée : de ${min} à ${max} °C, en degrés entiers.`,
    de: (min, max) => `Sollwert abgelehnt: von ${min} bis ${max} °C, ganze Grad.`,
    es: (min, max) => `Consigna rechazada: de ${min} a ${max} °C, en grados enteros.`,
  },
  setpointSet: {
    en: (value) => `Hot water setpoint: ${value} °C.`,
    fr: (value) => `Consigne eau chaude : ${value} °C.`,
    de: (value) => `Warmwasser-Sollwert: ${value} °C.`,
    es: (value) => `Consigna de agua caliente: ${value} °C.`,
  },
};
