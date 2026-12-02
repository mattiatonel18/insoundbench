export const LOCALES = ['it', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_STORAGE_KEY = 'insoundbench.locale';

const en = {
  'app.title': 'Insoundbench',
  'app.tagline': 'Draw a pedal schematic and play through it in real time, right in your browser.',
  'app.status': 'Work in progress: parameters, saving and the simulation are not available yet.',
  'language.label': 'Language',
  'footer.version': 'Version {version}',
  'footer.license': 'Free software, GPL-3.0-or-later',
  'tool.select': 'Select',
  'tool.wire': 'Wire',
  'tool.ground': 'Ground',
  'tool.label': 'Label',
  'tool.labelName': 'Net name',
  'action.rotate': 'Rotate',
  'action.mirror': 'Mirror',
  'action.delete': 'Delete',
  'action.undo': 'Undo',
  'action.redo': 'Redo',
  'palette.title': 'Components',
  'canvas.label': 'Schematic',
  'hint.select':
    'Click a part to select it, drag to move it. R rotates, M mirrors, Delete removes.',
  'hint.place': 'Click on the schematic to place the component. Esc stops.',
  'hint.wire': 'Click to start a wire, click again to continue. Double click or Esc to finish.',
  'hint.label': 'Click on a pin or a wire to name its net. Esc stops.',
  'issues.title': 'Checks',
  'issues.none': 'No problems found.',
  'issue.empty-circuit': 'The circuit has no components.',
  'issue.unknown-type': 'Component {component} has an unknown type.',
  'issue.no-ground': 'There is no ground: add a Ground label to a net.',
  'issue.pin-unconnected': 'Pin {component}.{pin} is not connected.',
  'issue.net-dangling': 'Net {net} has a single pin ({component}.{pin}).',
  'issue.label-conflict': 'The net {net} has different names.',
  'issue.source-shorted': 'Source {component} is short-circuited.',
  'issue.component-shorted': 'All pins of {component} are on the same net.',
  'component.resistor': 'Resistor',
  'component.capacitor': 'Capacitor',
  'component.diode': 'Diode',
  'component.opamp': 'Op-amp',
  'component.potentiometer': 'Potentiometer',
  'component.switch': 'Switch',
  'component.pushbutton': 'Push button',
  'component.voltage-source': 'Voltage source',
  'component.current-source': 'Current source',
  'component.sine-source': 'Sine source',
};

export type MessageKey = keyof typeof en;

const it: Record<MessageKey, string> = {
  'app.title': 'Insoundbench',
  'app.tagline':
    'Disegna lo schema di un pedale e suona attraverso di esso in tempo reale, direttamente nel browser.',
  'app.status':
    'Lavori in corso: parametri, salvataggio e simulazione non sono ancora disponibili.',
  'language.label': 'Lingua',
  'footer.version': 'Versione {version}',
  'footer.license': 'Software libero, GPL-3.0-or-later',
  'tool.select': 'Seleziona',
  'tool.wire': 'Filo',
  'tool.ground': 'Massa',
  'tool.label': 'Etichetta',
  'tool.labelName': 'Nome del nodo',
  'action.rotate': 'Ruota',
  'action.mirror': 'Specchia',
  'action.delete': 'Elimina',
  'action.undo': 'Annulla',
  'action.redo': 'Ripeti',
  'palette.title': 'Componenti',
  'canvas.label': 'Schema',
  'hint.select':
    'Clicca un componente per selezionarlo, trascinalo per spostarlo. R ruota, M specchia, Canc elimina.',
  'hint.place': 'Clicca sullo schema per posizionare il componente. Esc per fermarti.',
  'hint.wire':
    'Clicca per iniziare un filo, clicca ancora per continuare. Doppio clic o Esc per finire.',
  'hint.label': 'Clicca su un pin o su un filo per dare un nome al suo nodo. Esc per fermarti.',
  'issues.title': 'Controlli',
  'issues.none': 'Nessun problema trovato.',
  'issue.empty-circuit': 'Il circuito non ha componenti.',
  'issue.unknown-type': 'Il componente {component} ha un tipo sconosciuto.',
  'issue.no-ground': "Manca la massa: aggiungi un'etichetta Massa a un nodo.",
  'issue.pin-unconnected': 'Il pin {component}.{pin} non è collegato.',
  'issue.net-dangling': 'Il nodo {net} ha un solo pin ({component}.{pin}).',
  'issue.label-conflict': 'Il nodo {net} ha nomi diversi.',
  'issue.source-shorted': 'Il generatore {component} è in corto circuito.',
  'issue.component-shorted': 'Tutti i pin di {component} sono sullo stesso nodo.',
  'component.resistor': 'Resistenza',
  'component.capacitor': 'Condensatore',
  'component.diode': 'Diodo',
  'component.opamp': 'Amplificatore operazionale',
  'component.potentiometer': 'Potenziometro',
  'component.switch': 'Interruttore',
  'component.pushbutton': 'Pulsante',
  'component.voltage-source': 'Generatore di tensione',
  'component.current-source': 'Generatore di corrente',
  'component.sine-source': 'Generatore sinusoidale',
};

const messages: Record<Locale, Record<MessageKey, string>> = { en, it };

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

/** Picks the stored locale if valid, otherwise the first supported browser language. */
export function detectLocale(stored: string | null, languages: readonly string[]): Locale {
  if (isLocale(stored)) {
    return stored;
  }
  for (const language of languages) {
    const base = language.toLowerCase().split('-')[0];
    if (isLocale(base)) {
      return base;
    }
  }
  return DEFAULT_LOCALE;
}

export function translate(
  locale: Locale,
  key: MessageKey,
  params: Record<string, string> = {},
): string {
  return messages[locale][key].replace(
    /\{(\w+)\}/g,
    (match, name: string) => params[name] ?? match,
  );
}

export function readStoredLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage can be unavailable (private mode, blocked cookies): the choice is just not remembered.
  }
}

/** Text of a check of the editor (see `IssueCode`), with its component, pin and net filled in. */
export function issueText(
  locale: Locale,
  issue: { code: string; component?: string; pin?: string; net?: string },
): string {
  const key = `issue.${issue.code}`;
  if (!isMessageKey(key)) return issue.code;
  return translate(locale, key, {
    component: issue.component ?? '',
    pin: issue.pin ?? '',
    net: issue.net ?? '',
  });
}

/** Name of a component type for the palette, for example `core/resistor`; falls back to `fallback`. */
export function componentName(locale: Locale, type: string, fallback: string): string {
  const key = `component.${type.slice(type.indexOf('/') + 1)}`;
  return isMessageKey(key) ? translate(locale, key) : fallback;
}

function isMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}
