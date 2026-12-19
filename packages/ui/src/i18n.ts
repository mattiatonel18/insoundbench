export const LOCALES = ['it', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_STORAGE_KEY = 'insoundbench.locale';

const en = {
  'app.title': 'Insoundbench',
  'app.tagline': 'Draw a pedal schematic and play through it in real time, right in your browser.',
  'app.status': 'Pre-alpha: work in progress.',
  'sidebar.title': 'Side panel',
  'sidebar.show': 'Show the side panel',
  'sidebar.hide': 'Hide the side panel',
  'shortcuts.title': 'Help and shortcuts',
  'language.label': 'Language',
  'theme.label': 'Theme',
  'theme.auto': 'Automatic',
  'theme.dark': 'Dark',
  'theme.light': 'Light',
  'theme.blueprint': 'Blueprint',
  'theme.load': 'Load theme…',
  'theme.export': 'Save theme template',
  'theme.loaded': 'Theme "{name}" loaded.',
  'theme.error.not-json': 'The theme file is not valid JSON.',
  'theme.error.not-a-theme': 'The file is not a theme: it needs "name", "scheme" and "tokens".',
  'theme.error.no-name': 'The theme needs a "name" (up to 40 characters).',
  'theme.error.bad-scheme': 'The "scheme" of a theme is "dark" or "light".',
  'theme.error.bad-token': 'The token "{token}" is unknown or has a value that is not allowed.',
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
  'action.makeSubcircuit': 'Make a subcircuit of the selection',
  'action.openSubcircuit': 'Open the subcircuit',
  'subcircuit.editing': 'Editing the subcircuit "{name}"',
  'subcircuit.back': 'Back to the circuit',
  'subcircuit.name': 'Name',
  'subcircuit.ports': 'Ports',
  'subcircuit.noPorts': 'No ports: name a net, then add it here.',
  'subcircuit.addPort': 'Add a port…',
  'subcircuit.removePort': 'Remove the port {name}',
  'subcircuit.expose': 'Expose on the instance',
  'subcircuit.palette': 'Subcircuits',
  'subcircuit.namePrompt': 'Name of the subcircuit:',
  'subcircuit.defaultName': 'Stage',
  'subcircuit.made': 'Subcircuit "{name}" made: {instance} takes the place of the selection.',
  'action.undo': 'Undo',
  'action.redo': 'Redo',
  'file.new': 'New',
  'file.open': 'Open',
  'file.importSpice': 'Import SPICE…',
  'spice.line': 'line {line}',
  'spice.failed': 'The netlist cannot be imported. {problems}',
  'spice.imported': 'Netlist imported.',
  'spice.importedWarnings': 'Netlist imported, with notes. {warnings}',
  'file.save': 'Save',
  'file.name': 'Circuit name',
  'file.confirmNew': 'Discard the current circuit and start a new one?',
  'file.confirmOpen': 'Discard the current circuit and open the file?',
  'file.redrawn':
    'The file had no usable drawing: the parts were placed automatically, with a label on every pin.',
  'file.error.invalid-json': 'The file is not valid JSON.',
  'file.error.not-insoundbench': 'The file is not an Insoundbench circuit.',
  'file.error.unsupported-version':
    'The file uses a newer format (version {detail}). Update Insoundbench to open it.',
  'file.error.invalid-structure': 'The file is damaged: {detail} is not valid.',
  'file.error.unknown-type': 'The file uses an unknown component: {detail}.',
  'file.error.read': 'The file could not be read.',
  'dc.button': 'Calculate DC operating point',
  'dc.title': 'DC operating point',
  'dc.blocked': 'Fix the errors in the checks first.',
  'dc.voltages': 'Net voltages',
  'dc.currents': 'Source currents',
  'dc.note': 'Capacitors are open, inductors are shorted and sources have their value at time 0.',
  'audio.play': 'Play',
  'audio.stop': 'Stop',
  'audio.starting': 'Starting…',
  'audio.oversampling': 'Oversampling',
  'audio.hint': 'You hear the Audio output part, or the net named out if there is none.',
  'audio.noOutput':
    'Add an Audio output to the circuit (or name a net out) to choose what you hear.',
  'audio.restart': 'The circuit changed, so the sound stopped. Press Play to hear it again.',
  'audio.testTone': 'Test tone (440 Hz)',
  'panel.title': 'Controls',
  'panel.edit': 'Edit panel',
  'panel.skin': 'Style',
  'panel.skin.plain': 'Plain',
  'panel.skin.stompbox': 'Stompbox',
  'panel.skin.tweed': 'Tweed',
  'panel.done': 'Done',
  'panel.editHint':
    'Drag a control (or use the arrow keys) to place it, and type the name to show under it.',
  'panel.move': 'Move {name}',
  'panel.resetPositions': 'Automatic placement',
  'panel.on': 'On',
  'panel.off': 'Off',
  'panel.press': 'Press',
  'audio.guitar': 'Virtual guitar',
  'audio.file': 'Audio file',
  'audio.chooseFile': 'File',
  'audio.strum': 'Strum',
  'audio.error.no-file': 'Choose an audio file first.',
  'audio.error.file-error': 'The audio file could not be read.',
  'audio.title': 'Sound',
  'audio.volume': 'Volume',
  'audio.inputDevice': 'Audio input',
  'audio.outputDevice': 'Audio output',
  'audio.defaultDevice': 'Default',
  'audio.device': 'Device',
  'audio.inputGain': 'Input level (volts at full scale)',
  'audio.feedback': 'Use headphones: with speakers, the input can pick up the sound and howl.',
  'audio.error.mic-denied':
    'The browser did not allow the audio input. Allow it in the site settings and try again.',
  'audio.error.mic-missing':
    'No audio input device was found. Connect a microphone or sound card, or choose Test tone.',
  'audio.error.mic-unavailable': 'This browser cannot use an audio input.',
  'component.audio-input': 'Audio input',
  'component.audio-output': 'Audio output',
  'param.signal': 'Signal',
  'audio.playing': 'Playing.',
  'audio.failed': '{failed} of {total} steps did not converge.',
  'audio.error.singular':
    'The circuit has no unique solution (a part floats, or sources are in conflict).',
  'audio.error.no-convergence': 'The calculation did not converge.',
  'audio.error.no-worklet': 'This browser cannot play the simulation (no AudioWorklet).',
  'audio.error.other': 'The sound could not start: {message}',
  'spectrum.title': 'Spectrum and distortion',
  'spectrum.hint':
    'Sends a sine into the audio input of the circuit, faster than real time, and measures what comes out. The circuit needs an audio input.',
  'spectrum.frequency': 'Frequency (Hz)',
  'spectrum.amplitude': 'Input level (V peak)',
  'spectrum.measure': 'Measure',
  'spectrum.running': 'Measuring…',
  'spectrum.noInput': 'The circuit has no audio input: add one to measure it.',
  'spectrum.error.singular': 'The circuit has no unique solution, so it cannot be measured.',
  'spectrum.error.no-convergence':
    'The calculation did not converge, so the circuit cannot be measured.',
  'spectrum.error.invalid': 'The circuit cannot be measured.',
  'spectrum.failed': '{failed} of {total} steps did not converge: the result may be wrong.',
  'spectrum.screen': 'Spectrum of the output',
  'spectrum.axis': 'Level in dBV (peak) against frequency. The yellow ticks mark the harmonics.',
  'spectrum.measured': 'Tone measured: {frequency}.',
  'spectrum.fundamental': 'Fundamental',
  'spectrum.thd': 'Distortion (THD)',
  'spectrum.thdn': 'Distortion and noise (THD+N)',
  'spectrum.harmonic': 'Harmonic',
  'spectrum.frequencyColumn': 'Frequency',
  'spectrum.level': 'Level',
  'spectrum.relative': 'Relative to the fundamental',
  'response.title': 'Frequency response',
  'response.hint':
    'Sweeps a sine through the audio input and plots the gain and the phase of the output (a Bode plot). The circuit needs an audio input. Use a low level to measure the circuit as a linear one.',
  'response.start': 'From (Hz)',
  'response.end': 'To (Hz)',
  'response.density': 'Points per decade',
  'response.amplitude': 'Input level (V peak)',
  'response.measure': 'Measure',
  'response.running': 'Measuring… {done} of {total}',
  'response.screen': 'Gain and phase of the output',
  'response.axis':
    'Gain in dB (top) and phase in degrees (bottom) against frequency, on a log scale. The grey line marks 20 kHz, the end of the audio band.',
  'response.note':
    'The size of the simulation step lowers the highs: with 1x oversampling the gain near 20 kHz can be several dB too low. Use 4x for a precise plot.',
  'response.peak': 'Highest gain: {gain} at {frequency}.',
  'response.low': 'Lower -3 dB point: {frequency}.',
  'response.high': 'Upper -3 dB point: {frequency}.',
  'response.failed': '{failed} simulation steps did not converge: the plot may be wrong.',
  'scope.title': 'Oscilloscope',
  'scope.hint':
    'Choose the nets to watch (up to 8), or select a wire in the schematic and press Add. The signals appear while the sound plays.',
  'scope.nets': 'Nets to watch',
  'scope.noNets': 'The circuit has no net to watch yet.',
  'scope.addSelected': 'Add the selected wire',
  'scope.clear': 'Remove all',
  'scope.freeze': 'Freeze',
  'scope.run': 'Resume',
  'scope.single': 'Single',
  'scope.singleHint': 'Wait for the trigger, then freeze the screen on the first capture',
  'scope.singleNeedsTrigger': 'Turn the trigger on (rising or falling edge) to use Single',
  'scope.armed': 'Waiting for the trigger: the screen freezes at the first crossing of the level.',
  'scope.frozen':
    'Frozen: the screen shows the last capture, and the settings still apply to it. Press Resume to follow the signals again.',
  'scope.tooMany': 'At most 8 nets can be watched at once.',
  'scope.timePerDiv': 'Time per division',
  'scope.voltsPerDiv': 'Volts per division',
  'scope.auto': 'Auto',
  'scope.coupling': 'Coupling',
  'scope.dc': 'DC',
  'scope.ac': 'AC (without the DC part)',
  'scope.trigger': 'Trigger',
  'scope.triggerOff': 'Off',
  'scope.triggerRising': 'Rising edge',
  'scope.triggerFalling': 'Falling edge',
  'scope.level': 'Trigger level (V)',
  'scope.waiting': 'Press Play to see the signals.',
  'scope.pickNet': 'Choose a net to watch.',
  'scope.untriggered': 'The trigger found no crossing of the level: showing the latest samples.',
  'scope.screen': 'Oscilloscope screen',
  'scope.net': 'Net',
  'scope.peakToPeak': 'Peak to peak',
  'scope.mean': 'DC',
  'scope.rms': 'RMS (AC)',
  'dc.error.singular':
    'The circuit has no unique solution (a part floats, or sources are in conflict).',
  'dc.error.no-convergence': 'The calculation did not converge.',
  'dc.error.invalid': 'The circuit cannot be simulated: {message}',
  'palette.title': 'Components',
  'canvas.label': 'Schematic',
  'hint.select':
    'Click a part to select it, drag to move it. Drag on empty space to select an area (left to right: what is inside; right to left: what it touches), Shift+click adds or removes a part, Ctrl+A selects all, the arrows move the selection. R rotates, M mirrors (also a group), Ctrl+C / Ctrl+V copy and paste, Delete removes.',
  'hint.place': 'Click on the schematic to place the component. Esc stops.',
  'hint.wire': 'Click to start a wire, click again to continue. Double click or Esc to finish.',
  'hint.shortcuts':
    'Shortcuts: W wire, G ground, Shift+R/C/L/D/P/S/V resistor, capacitor, inductor, diode, potentiometer, switch, voltage source. R rotate, M mirror, Ctrl+C / Ctrl+V copy and paste, Ctrl+Z undo. View: + and - zoom, 0 resets, Ctrl+wheel zooms at the pointer, Space+drag or the middle button moves the view.',
  'zoom.label': 'View',
  'zoom.in': 'Zoom in',
  'zoom.out': 'Zoom out',
  'zoom.reset': '100 %',
  'zoom.fit': 'Fit',
  'rename.label': 'Name',
  'rename.invalid': 'Use letters, digits and _, and do not start with a digit.',
  'rename.duplicate': 'Another component already has this name.',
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
  'properties.title': 'Properties',
  'properties.none': 'Select a component to edit its values.',
  'properties.stepUp': 'Next value in the series',
  'properties.stepDown': 'Previous value in the series',
  'param.resistance': 'Resistance',
  'param.capacitance': 'Capacitance',
  'param.inductance': 'Inductance',
  'param.bf': 'Forward gain (custom)',
  'param.br': 'Reverse gain (custom)',
  'param.model': 'Type',
  'param.is': 'Saturation current (custom)',
  'param.n': 'Emission coefficient (custom)',
  'param.gain': 'Open-loop gain',
  'param.gbw': 'Gain-bandwidth product',
  'param.slew': 'Slew rate',
  'param.rout': 'Output resistance',
  'param.position': 'Position',
  'param.taper': 'Taper',
  'param.closed': 'Closed',
  'param.pressed': 'Pressed',
  'param.thrown': 'Thrown',
  'param.panel': 'Show on panel (LED only)',
  'param.voltage': 'Voltage',
  'param.current': 'Current',
  'param.amplitude': 'Amplitude',
  'param.frequency': 'Frequency',
  'param.offset': 'Offset',
  'choice.linear': 'Linear',
  'choice.log': 'Logarithmic',
  'choice.revlog': 'Reverse logarithmic',
  'choice.silicon': 'Silicon',
  'choice.germanium': 'Germanium',
  'choice.led': 'LED',
  'choice.custom': 'Custom',
  'component.resistor': 'Resistor',
  'component.capacitor': 'Capacitor',
  'component.inductor': 'Inductor',
  'component.npn': 'NPN transistor',
  'component.pnp': 'PNP transistor',
  'component.tip.npn': 'Bipolar transistor (NPN)',
  'component.tip.pnp': 'Bipolar transistor (PNP)',
  'component.diode': 'Diode',
  'component.tip.diode': 'Diode, LED',
  'component.opamp': 'Op-amp',
  'component.potentiometer': 'Potentiometer',
  'component.switch': 'Switch',
  'component.switch-spdt': 'Change-over switch',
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
  'app.status': 'Pre-alfa: in lavorazione.',
  'sidebar.title': 'Pannello laterale',
  'sidebar.show': 'Mostra il pannello laterale',
  'sidebar.hide': 'Nascondi il pannello laterale',
  'shortcuts.title': 'Aiuto e scorciatoie',
  'language.label': 'Lingua',
  'theme.label': 'Tema',
  'theme.auto': 'Automatico',
  'theme.dark': 'Scuro',
  'theme.light': 'Chiaro',
  'theme.blueprint': 'Blueprint',
  'theme.load': 'Carica tema…',
  'theme.export': 'Salva modello di tema',
  'theme.loaded': 'Tema "{name}" caricato.',
  'theme.error.not-json': 'Il file del tema non è un JSON valido.',
  'theme.error.not-a-theme': 'Il file non è un tema: servono "name", "scheme" e "tokens".',
  'theme.error.no-name': 'Il tema ha bisogno di un "name" (fino a 40 caratteri).',
  'theme.error.bad-scheme': 'Lo "scheme" di un tema è "dark" oppure "light".',
  'theme.error.bad-token': 'Il token "{token}" non esiste o ha un valore non ammesso.',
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
  'action.makeSubcircuit': 'Crea un sottocircuito dalla selezione',
  'action.openSubcircuit': 'Apri il sottocircuito',
  'subcircuit.editing': 'Modifica del sottocircuito "{name}"',
  'subcircuit.back': 'Torna al circuito',
  'subcircuit.name': 'Nome',
  'subcircuit.ports': 'Porte',
  'subcircuit.noPorts': 'Nessuna porta: dai un nome a una rete, poi aggiungila qui.',
  'subcircuit.addPort': 'Aggiungi una porta…',
  'subcircuit.removePort': 'Togli la porta {name}',
  'subcircuit.expose': "Esponi sull'istanza",
  'subcircuit.palette': 'Sottocircuiti',
  'subcircuit.namePrompt': 'Nome del sottocircuito:',
  'subcircuit.defaultName': 'Stadio',
  'subcircuit.made': 'Sottocircuito "{name}" creato: {instance} prende il posto della selezione.',
  'action.undo': 'Annulla',
  'action.redo': 'Ripeti',
  'file.new': 'Nuovo',
  'file.open': 'Apri',
  'file.importSpice': 'Importa SPICE…',
  'spice.line': 'riga {line}',
  'spice.failed': 'La netlist non si può importare. {problems}',
  'spice.imported': 'Netlist importata.',
  'spice.importedWarnings': 'Netlist importata, con note. {warnings}',
  'file.save': 'Salva',
  'file.name': 'Nome del circuito',
  'file.confirmNew': 'Scartare il circuito attuale e cominciarne uno nuovo?',
  'file.confirmOpen': 'Scartare il circuito attuale e aprire il file?',
  'file.redrawn':
    "Il file non aveva un disegno utilizzabile: i componenti sono stati disposti automaticamente, con un'etichetta su ogni pin.",
  'file.error.invalid-json': 'Il file non è un JSON valido.',
  'file.error.not-insoundbench': 'Il file non è un circuito di Insoundbench.',
  'file.error.unsupported-version':
    'Il file usa un formato più recente (versione {detail}). Aggiorna Insoundbench per aprirlo.',
  'file.error.invalid-structure': 'Il file è danneggiato: {detail} non è valido.',
  'file.error.unknown-type': 'Il file usa un componente sconosciuto: {detail}.',
  'file.error.read': 'Impossibile leggere il file.',
  'dc.button': 'Calcola il punto di lavoro DC',
  'dc.title': 'Punto di lavoro DC',
  'dc.blocked': 'Correggi prima gli errori nei controlli.',
  'dc.voltages': 'Tensioni dei nodi',
  'dc.currents': 'Correnti dei generatori',
  'dc.note':
    'I condensatori sono aperti, gli induttori in corto e i generatori hanno il valore al tempo 0.',
  'audio.play': 'Riproduci',
  'audio.stop': 'Ferma',
  'audio.starting': 'Avvio…',
  'audio.oversampling': 'Sovracampionamento',
  'audio.hint': 'Si sente il componente Uscita audio, oppure il nodo chiamato out se manca.',
  'audio.noOutput':
    "Aggiungi al circuito un'Uscita audio (o chiama out un nodo) per scegliere cosa ascoltare.",
  'audio.restart':
    'Il circuito è cambiato, quindi il suono si è fermato. Premi Riproduci per riascoltarlo.',
  'audio.testTone': 'Tono di prova (440 Hz)',
  'panel.title': 'Controlli',
  'panel.edit': 'Modifica pannello',
  'panel.skin': 'Stile',
  'panel.skin.plain': 'Semplice',
  'panel.skin.stompbox': 'Scatola scura',
  'panel.skin.tweed': 'Tweed',
  'panel.done': 'Fine',
  'panel.editHint':
    'Trascina un controllo (o usa le frecce) per posizionarlo e scrivi il nome da mostrare sotto.',
  'panel.move': 'Sposta {name}',
  'panel.resetPositions': 'Posizionamento automatico',
  'panel.on': 'Acceso',
  'panel.off': 'Spento',
  'panel.press': 'Premi',
  'audio.guitar': 'Chitarra virtuale',
  'audio.file': 'File audio',
  'audio.chooseFile': 'File',
  'audio.strum': 'Strimpella',
  'audio.error.no-file': 'Scegli prima un file audio.',
  'audio.error.file-error': 'Il file audio non può essere letto.',
  'audio.title': 'Suono',
  'audio.volume': 'Volume',
  'audio.inputDevice': 'Ingresso audio',
  'audio.outputDevice': 'Uscita audio',
  'audio.defaultDevice': 'Predefinito',
  'audio.device': 'Dispositivo',
  'audio.inputGain': 'Livello di ingresso (volt a fondo scala)',
  'audio.feedback':
    "Usa le cuffie: con gli altoparlanti l'ingresso può captare il suono e fischiare.",
  'audio.error.mic-denied':
    "Il browser non ha consentito l'ingresso audio. Consentilo nelle impostazioni del sito e riprova.",
  'audio.error.mic-missing':
    'Nessun ingresso audio trovato. Collega un microfono o una scheda audio, oppure scegli Tono di prova.',
  'audio.error.mic-unavailable': 'Questo browser non può usare un ingresso audio.',
  'component.audio-input': 'Ingresso audio',
  'component.audio-output': 'Uscita audio',
  'param.signal': 'Segnale',
  'audio.playing': 'In riproduzione.',
  'audio.failed': '{failed} passi su {total} non sono arrivati a convergenza.',
  'audio.error.singular':
    'Il circuito non ha una soluzione unica (un componente è scollegato o i generatori sono in conflitto).',
  'audio.error.no-convergence': 'Il calcolo non è arrivato a convergenza.',
  'audio.error.no-worklet':
    'Questo browser non può riprodurre la simulazione (manca AudioWorklet).',
  'audio.error.other': 'Non è stato possibile avviare il suono: {message}',
  'spectrum.title': 'Spettro e distorsione',
  'spectrum.hint':
    "Invia una sinusoide all'ingresso audio del circuito, più veloce del tempo reale, e misura quello che esce. Il circuito deve avere un ingresso audio.",
  'spectrum.frequency': 'Frequenza (Hz)',
  'spectrum.amplitude': 'Livello in ingresso (V di picco)',
  'spectrum.measure': 'Misura',
  'spectrum.running': 'Misura in corso…',
  'spectrum.noInput': 'Il circuito non ha un ingresso audio: aggiungine uno per misurarlo.',
  'spectrum.error.singular': 'Il circuito non ha una soluzione unica, quindi non si può misurare.',
  'spectrum.error.no-convergence':
    'Il calcolo non è arrivato a convergenza, quindi il circuito non si può misurare.',
  'spectrum.error.invalid': 'Il circuito non si può misurare.',
  'spectrum.failed':
    '{failed} passi su {total} non sono arrivati a convergenza: il risultato potrebbe essere sbagliato.',
  'spectrum.screen': "Spettro dell'uscita",
  'spectrum.axis':
    'Livello in dBV (picco) in funzione della frequenza. I segni gialli indicano le armoniche.',
  'spectrum.measured': 'Tono misurato: {frequency}.',
  'spectrum.fundamental': 'Fondamentale',
  'spectrum.thd': 'Distorsione (THD)',
  'spectrum.thdn': 'Distorsione e rumore (THD+N)',
  'spectrum.harmonic': 'Armonica',
  'spectrum.frequencyColumn': 'Frequenza',
  'spectrum.level': 'Livello',
  'spectrum.relative': 'Rispetto alla fondamentale',
  'response.title': 'Risposta in frequenza',
  'response.hint':
    "Fa scorrere una sinusoide nell'ingresso audio e disegna guadagno e fase dell'uscita (diagramma di Bode). Il circuito deve avere un ingresso audio. Usa un livello basso per misurare il circuito come lineare.",
  'response.start': 'Da (Hz)',
  'response.end': 'A (Hz)',
  'response.density': 'Punti per decade',
  'response.amplitude': 'Livello in ingresso (V di picco)',
  'response.measure': 'Misura',
  'response.running': 'Misura in corso… {done} di {total}',
  'response.screen': "Guadagno e fase dell'uscita",
  'response.axis':
    'Guadagno in dB (sopra) e fase in gradi (sotto) in funzione della frequenza, su scala logaritmica. La linea grigia segna 20 kHz, la fine della banda audio.',
  'response.note':
    "La dimensione del passo di simulazione abbassa gli acuti: con l'oversampling 1x il guadagno vicino a 20 kHz può essere di diversi dB troppo basso. Usa 4x per un grafico preciso.",
  'response.peak': 'Guadagno massimo: {gain} a {frequency}.',
  'response.low': 'Punto a -3 dB inferiore: {frequency}.',
  'response.high': 'Punto a -3 dB superiore: {frequency}.',
  'response.failed':
    '{failed} passi di simulazione non sono arrivati a convergenza: il grafico potrebbe essere sbagliato.',
  'scope.title': 'Oscilloscopio',
  'scope.hint':
    'Scegli i nodi da osservare (al massimo 8), oppure seleziona un filo nello schema e premi Aggiungi. I segnali compaiono mentre il suono è in riproduzione.',
  'scope.nets': 'Nodi da osservare',
  'scope.noNets': 'Il circuito non ha ancora nodi da osservare.',
  'scope.addSelected': 'Aggiungi il filo selezionato',
  'scope.clear': 'Togli tutti',
  'scope.freeze': 'Blocca',
  'scope.run': 'Riprendi',
  'scope.single': 'Singolo',
  'scope.singleHint': 'Aspetta il trigger e blocca lo schermo alla prima cattura',
  'scope.singleNeedsTrigger': 'Attiva il trigger (fronte di salita o discesa) per usare Singolo',
  'scope.armed':
    'In attesa del trigger: lo schermo si blocca al primo attraversamento del livello.',
  'scope.frozen':
    "Bloccato: lo schermo mostra l'ultima cattura e le impostazioni valgono ancora per essa. Premi Riprendi per seguire di nuovo i segnali.",
  'scope.tooMany': 'Si possono osservare al massimo 8 nodi alla volta.',
  'scope.timePerDiv': 'Tempo per divisione',
  'scope.voltsPerDiv': 'Volt per divisione',
  'scope.auto': 'Auto',
  'scope.coupling': 'Accoppiamento',
  'scope.dc': 'DC',
  'scope.ac': 'AC (senza la parte continua)',
  'scope.trigger': 'Trigger',
  'scope.triggerOff': 'Spento',
  'scope.triggerRising': 'Fronte di salita',
  'scope.triggerFalling': 'Fronte di discesa',
  'scope.level': 'Livello del trigger (V)',
  'scope.waiting': 'Premi Riproduci per vedere i segnali.',
  'scope.pickNet': 'Scegli un nodo da osservare.',
  'scope.untriggered':
    'Il trigger non ha trovato un passaggio dal livello: si vedono gli ultimi campioni.',
  'scope.screen': "Schermo dell'oscilloscopio",
  'scope.net': 'Nodo',
  'scope.peakToPeak': 'Picco-picco',
  'scope.mean': 'DC',
  'scope.rms': 'RMS (AC)',
  'dc.error.singular':
    'Il circuito non ha una soluzione unica (un componente è scollegato o i generatori sono in conflitto).',
  'dc.error.no-convergence': 'Il calcolo non è arrivato a convergenza.',
  'dc.error.invalid': 'Il circuito non può essere simulato: {message}',
  'palette.title': 'Componenti',
  'canvas.label': 'Schema',
  'hint.select':
    "Clicca un componente per selezionarlo, trascinalo per spostarlo. Trascina su uno spazio vuoto per selezionare un'area (da sinistra a destra: ciò che è dentro; da destra a sinistra: ciò che tocca), Maiusc+clic aggiunge o toglie un elemento, Ctrl+A seleziona tutto, le frecce spostano la selezione. R ruota, M specchia (anche un gruppo), Ctrl+C / Ctrl+V copia e incolla, Canc elimina.",
  'hint.place': 'Clicca sullo schema per posizionare il componente. Esc per fermarti.',
  'hint.wire':
    'Clicca per iniziare un filo, clicca ancora per continuare. Doppio clic o Esc per finire.',
  'hint.shortcuts':
    'Scorciatoie: W filo, G massa, Maiusc+R/C/L/D/P/S/V resistore, condensatore, induttore, diodo, potenziometro, interruttore, generatore di tensione. R ruota, M specchia, Ctrl+C / Ctrl+V copia e incolla, Ctrl+Z annulla. Vista: + e - zoom, 0 ripristina, Ctrl+rotella ingrandisce nel punto del puntatore, Spazio+trascina o tasto centrale sposta la vista.',
  'zoom.label': 'Vista',
  'zoom.in': 'Ingrandisci',
  'zoom.out': 'Riduci',
  'zoom.reset': '100 %',
  'zoom.fit': 'Adatta',
  'rename.label': 'Nome',
  'rename.invalid': 'Usa lettere, cifre e _, e non iniziare con una cifra.',
  'rename.duplicate': 'Un altro componente ha già questo nome.',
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
  'properties.title': 'Proprietà',
  'properties.none': 'Seleziona un componente per modificarne i valori.',
  'properties.stepUp': 'Valore successivo della serie',
  'properties.stepDown': 'Valore precedente della serie',
  'param.resistance': 'Resistenza',
  'param.capacitance': 'Capacità',
  'param.inductance': 'Induttanza',
  'param.bf': 'Guadagno diretto (personalizzato)',
  'param.br': 'Guadagno inverso (personalizzato)',
  'param.model': 'Tipo',
  'param.is': 'Corrente di saturazione (personalizzato)',
  'param.n': 'Coefficiente di emissione (personalizzato)',
  'param.gain': 'Guadagno ad anello aperto',
  'param.gbw': 'Prodotto guadagno-banda',
  'param.slew': 'Slew rate (velocità di salita)',
  'param.rout': "Resistenza d'uscita",
  'param.position': 'Posizione',
  'param.taper': 'Andamento',
  'param.closed': 'Chiuso',
  'param.pressed': 'Premuto',
  'param.thrown': 'Commutato',
  'param.panel': 'Mostra sul pannello (solo LED)',
  'param.voltage': 'Tensione',
  'param.current': 'Corrente',
  'param.amplitude': 'Ampiezza',
  'param.frequency': 'Frequenza',
  'param.offset': 'Offset',
  'choice.linear': 'Lineare',
  'choice.log': 'Logaritmico',
  'choice.revlog': 'Logaritmico inverso',
  'choice.silicon': 'Silicio',
  'choice.germanium': 'Germanio',
  'choice.led': 'LED',
  'choice.custom': 'Personalizzato',
  'component.resistor': 'Resistenza',
  'component.capacitor': 'Condensatore',
  'component.inductor': 'Induttore',
  'component.npn': 'Transistor NPN',
  'component.pnp': 'Transistor PNP',
  'component.tip.npn': 'Transistor bipolare (NPN)',
  'component.tip.pnp': 'Transistor bipolare (PNP)',
  'component.diode': 'Diodo',
  'component.tip.diode': 'Diodo, LED',
  'component.opamp': 'Amplificatore operazionale',
  'component.potentiometer': 'Potenziometro',
  'component.switch': 'Interruttore',
  'component.switch-spdt': 'Deviatore',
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
/** The name shown as the tooltip of a component in the palette (a few say more than their name). */
export function componentTip(locale: Locale, type: string, fallback: string): string {
  const key = `component.tip.${type.slice(type.indexOf('/') + 1)}`;
  return isMessageKey(key) ? translate(locale, key) : componentName(locale, type, fallback);
}

export function componentName(locale: Locale, type: string, fallback: string): string {
  const key = `component.${type.slice(type.indexOf('/') + 1)}`;
  return isMessageKey(key) ? translate(locale, key) : fallback;
}

function isMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}

/** Label of a parameter of a component; falls back to the label of the plugin. */
export function paramLabel(locale: Locale, id: string, fallback: string): string {
  const key = `param.${id}`;
  return isMessageKey(key) ? translate(locale, key) : fallback;
}

/** Label of a value of a `choice` parameter; falls back to the value itself. */
export function choiceLabel(locale: Locale, value: string): string {
  const key = `choice.${value}`;
  return isMessageKey(key) ? translate(locale, key) : value;
}
