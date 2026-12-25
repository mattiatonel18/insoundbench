import type { Locale } from './i18n';

/** One page of the guide or one tutorial: a title, some paragraphs and, for a tutorial, numbered steps. */
export interface HelpTopic {
  id: string;
  title: string;
  paragraphs: readonly string[];
  steps?: readonly string[];
}

export interface HelpContent {
  guide: readonly HelpTopic[];
  tutorials: readonly HelpTopic[];
}

const en: HelpContent = {
  guide: [
    {
      id: 'about',
      title: 'What Insoundbench is',
      paragraphs: [
        'Insoundbench draws a guitar or bass pedal as a circuit, solves it in real time in your browser and lets you play through it. Nothing is sent anywhere: the program runs on your computer.',
        'The menus are at the top: File (new, open, save, import SPICE), Edit (undo, rotate, subcircuits…), Simulation (play, oversampling, audio devices) and View (pedal or pedalboard, theme, measuring instruments).',
      ],
    },
    {
      id: 'drawing',
      title: 'Drawing a circuit',
      paragraphs: [
        'Components are in the Components list of the side panel: click one, then click on the drawing to place it. With the Wire tool (W) click from pin to pin; the Ground tool (G) and the Label tool give names to nets, and two points with the same name are connected.',
        'Select a component to edit its values (resistance, capacitance, transistor model…) in the properties panel. R rotates and M mirrors the selection. The name and the value written next to a component can be dragged, or hidden, from the same panel.',
        'A circuit needs an audio input (IN1) and an audio output (OUT1) to be played; the checks in the side panel tell you what is missing.',
      ],
    },
    {
      id: 'sound',
      title: 'Playing through the circuit',
      paragraphs: [
        'Simulation > Play starts the sound. Choose the audio input in Simulation > Audio input: a real input, the virtual guitar, a recorded guitar sample, a file, a test tone or noise. Oversampling 2x or 4x makes distortion more accurate and uses more of the processor.',
        'The virtual guitar has six strings (keys 1 to 6) and a fret chosen with the buttons or with Z X C V B N M , . / (frets 0 to 9). The Strum button plays all the strings.',
        'Use headphones with a live input, or the sound can feed back into the microphone.',
      ],
    },
    {
      id: 'pedalboard',
      title: 'Pedal and pedalboard',
      paragraphs: [
        'View > Pedalboard shows pedals as boxes with only their knobs, switches and lights. Add pedals from the side panel (an example, or a circuit file). Drag a box by its title to move it, and drag from a round jack to another jack to plug a cable; click a cable to unplug it.',
        'The pedal pencil (✎) opens a pedal for editing as a circuit and the arrow (↻) updates it from a file. A pedal with a footswitch can be bypassed.',
      ],
    },
    {
      id: 'measure',
      title: 'Measuring',
      paragraphs: [
        'View > Measure shows or hides the oscilloscope, the spectrum and distortion analyser and the frequency response. The oscilloscope shows any net while the sound plays; the other two run a measurement on request, with a test tone or a sweep.',
      ],
    },
    {
      id: 'files',
      title: 'Files and themes',
      paragraphs: [
        'File > Save writes the circuit as a .json file that you keep. Open reads it back. Import SPICE reads a netlist and draws it; a part with no model of its own is reported, never guessed.',
        'View > Theme changes the colours: Automatic follows your system. Load theme reads a theme file and Save theme template writes one to start from.',
      ],
    },
  ],
  tutorials: [
    {
      id: 'first',
      title: 'Your first circuit: a voltage divider',
      paragraphs: [
        'Two resistors, a source and a probe: the shortest circuit that can be checked by hand.',
      ],
      steps: [
        'File > New to start with an empty drawing.',
        'From the Components list place an audio input, an audio output and two resistors.',
        'Choose the Wire tool (W) and join them: input to the first resistor, the first resistor to the second and to the output, and the second resistor to ground (Ground tool, G).',
        'Select each resistor and set its resistance in the properties panel; for 10 kΩ over 10 kΩ the output is half the input.',
        'In the side panel press Calculate DC operating point to see the voltages of the nets, and check them against your calculation.',
      ],
    },
    {
      id: 'play',
      title: 'Playing through a pedal',
      paragraphs: ['Hear a circuit with the virtual guitar.'],
      steps: [
        'View > Pedalboard, then in the side panel use Add an example and choose a pedal (for instance the fuzz).',
        'Simulation > Audio input > Virtual guitar. Simulation > Play.',
        'Press the keys 1 to 6, or the Strum button, to play the strings. Change the fret with Z X C V B N M , . / to get other notes.',
        'Turn the knobs of the pedal while you play. Click its footswitch to bypass it.',
      ],
    },
    {
      id: 'board',
      title: 'A pedalboard with cables',
      paragraphs: ['Chain several pedals and change the order by plugging the cables yourself.'],
      steps: [
        'In View > Pedalboard add two or three pedals from the side panel. They start as a chain.',
        'Drag a box by its title to put it where you want.',
        'Drag from the round jack on the right of a box to the jack on the left of another to plug a cable. Click a cable and then its cross to unplug it.',
        'A pedal that is not on the path from the guitar to the output is drawn faded and is not heard. Chain in order puts everything back in a line.',
        'Several cables into one input are mixed; one output into several inputs is a Y cable.',
      ],
    },
    {
      id: 'wah',
      title: 'The wah with the treadle',
      paragraphs: ['A resonant filter with an inductor, moved with a rocker.'],
      steps: [
        'In the pedalboard add the example "Resonant wah".',
        'Play a steady sound: choose Test tone (440 Hz) or the virtual guitar and press Play.',
        'Drag the Wah treadle down: the peak of the filter goes up from about 400 Hz to about 2.2 kHz.',
        'Use View > Measure > Frequency response to see the peak at different positions of the treadle.',
        'Press ✎ on the pedal to see its schematic: the inductor and the capacitors set the peak.',
      ],
    },
  ],
};

const it: HelpContent = {
  guide: [
    {
      id: 'about',
      title: 'Che cos’è Insoundbench',
      paragraphs: [
        'Insoundbench disegna un pedale per chitarra o basso come circuito, lo risolve in tempo reale nel browser e ti lascia suonarci attraverso. Non viene inviato nulla: il programma gira sul tuo computer.',
        'I menu sono in alto: File (nuovo, apri, salva, importa SPICE), Modifica (annulla, ruota, sottocircuiti…), Simulazione (play, sovracampionamento, dispositivi audio) e Visualizza (pedale o pedaliera, tema, strumenti di misura).',
      ],
    },
    {
      id: 'drawing',
      title: 'Disegnare un circuito',
      paragraphs: [
        'I componenti sono nell’elenco Componenti del pannello laterale: cliccane uno, poi clicca sul disegno per posizionarlo. Con lo strumento Filo (W) clicca da piedino a piedino; gli strumenti Massa (G) ed Etichetta danno un nome ai nodi, e due punti con lo stesso nome sono collegati.',
        'Seleziona un componente per cambiarne i valori (resistenza, capacità, modello del transistor…) nel pannello delle proprietà. R ruota e M specchia la selezione. Il nome e il valore scritti accanto a un componente si possono trascinare, o nascondere, dallo stesso pannello.',
        'Per suonare un circuito servono un ingresso audio (IN1) e un’uscita audio (OUT1); i controlli nel pannello laterale dicono cosa manca.',
      ],
    },
    {
      id: 'sound',
      title: 'Suonare attraverso il circuito',
      paragraphs: [
        'Simulazione > Riproduci avvia il suono. Scegli l’ingresso audio in Simulazione > Ingresso audio: un ingresso reale, la chitarra virtuale, un campione di chitarra registrato, un file, un tono di prova o rumore. Il sovracampionamento 2x o 4x rende più accurata la distorsione e usa più processore.',
        'La chitarra virtuale ha sei corde (tasti da 1 a 6) e un tasto scelto con i pulsanti o con Z X C V B N M , . / (tasti da 0 a 9). Il pulsante Strimpella suona tutte le corde.',
        'Usa le cuffie con un ingresso reale, altrimenti il suono può rientrare nel microfono.',
      ],
    },
    {
      id: 'pedalboard',
      title: 'Pedale e pedaliera',
      paragraphs: [
        'Visualizza > Pedaliera mostra i pedali come scatole con solo manopole, interruttori e luci. Aggiungi i pedali dal pannello laterale (un esempio o un file di circuito). Trascina una scatola dal titolo per spostarla, e trascina da un jack tondo a un altro jack per collegare un cavo; clicca un cavo per scollegarlo.',
        'La matita (✎) del pedale lo apre per modificarlo come circuito e la freccia (↻) lo aggiorna da un file. Un pedale con un footswitch si può escludere (bypass).',
      ],
    },
    {
      id: 'measure',
      title: 'Misurare',
      paragraphs: [
        'Visualizza > Misure mostra o nasconde l’oscilloscopio, l’analisi di spettro e distorsione e la risposta in frequenza. L’oscilloscopio mostra un nodo qualsiasi mentre il suono suona; gli altri due eseguono una misura a richiesta, con un tono di prova o una scansione.',
      ],
    },
    {
      id: 'files',
      title: 'File e temi',
      paragraphs: [
        'File > Salva scrive il circuito in un file .json che conservi. Apri lo rilegge. Importa SPICE legge una netlist e la disegna; un componente senza un suo modello viene segnalato, mai indovinato.',
        'Visualizza > Tema cambia i colori: Automatico segue il sistema. Carica tema legge un file di tema e Salva modello di tema ne scrive uno da cui partire.',
      ],
    },
  ],
  tutorials: [
    {
      id: 'first',
      title: 'Il primo circuito: un partitore di tensione',
      paragraphs: [
        'Due resistori, una sorgente e un’uscita: il circuito più breve che si può controllare a mano.',
      ],
      steps: [
        'File > Nuovo per partire da un disegno vuoto.',
        'Dall’elenco Componenti posiziona un ingresso audio, un’uscita audio e due resistori.',
        'Scegli lo strumento Filo (W) e collegali: ingresso al primo resistore, il primo resistore al secondo e all’uscita, e il secondo resistore a massa (strumento Massa, G).',
        'Seleziona ogni resistore e imposta la resistenza nel pannello delle proprietà; con 10 kΩ su 10 kΩ l’uscita è metà dell’ingresso.',
        'Nel pannello laterale premi Calcola il punto di lavoro DC per vedere le tensioni dei nodi e confrontale con il tuo calcolo.',
      ],
    },
    {
      id: 'play',
      title: 'Suonare attraverso un pedale',
      paragraphs: ['Ascoltare un circuito con la chitarra virtuale.'],
      steps: [
        'Visualizza > Pedaliera, poi nel pannello laterale usa Aggiungi un esempio e scegli un pedale (per esempio il fuzz).',
        'Simulazione > Ingresso audio > Chitarra virtuale. Simulazione > Riproduci.',
        'Premi i tasti da 1 a 6, o il pulsante Strimpella, per suonare le corde. Cambia il tasto con Z X C V B N M , . / per ottenere altre note.',
        'Gira le manopole del pedale mentre suoni. Clicca il suo footswitch per escluderlo.',
      ],
    },
    {
      id: 'board',
      title: 'Una pedaliera con i cavi',
      paragraphs: ['Collega più pedali e cambia l’ordine collegando i cavi da te.'],
      steps: [
        'In Visualizza > Pedaliera aggiungi due o tre pedali dal pannello laterale. Partono in catena.',
        'Trascina una scatola dal titolo per metterla dove vuoi.',
        'Trascina dal jack tondo a destra di una scatola al jack a sinistra di un’altra per collegare un cavo. Clicca un cavo e poi la sua croce per scollegarlo.',
        'Un pedale che non è sul percorso dalla chitarra all’uscita è disegnato sbiadito e non si sente. Collega in catena rimette tutto in fila.',
        'Più cavi in un ingresso vengono mescolati; un’uscita su più ingressi è un cavo a Y.',
      ],
    },
    {
      id: 'wah',
      title: 'Il wah con il bilanciere',
      paragraphs: ['Un filtro risonante con un induttore, mosso con un bilanciere.'],
      steps: [
        'Nella pedaliera aggiungi l’esempio "Resonant wah".',
        'Suona un suono costante: scegli Tono di prova (440 Hz) o la chitarra virtuale e premi Riproduci.',
        'Trascina verso il basso il bilanciere Wah: il picco del filtro sale da circa 400 Hz a circa 2,2 kHz.',
        'Usa Visualizza > Misure > Risposta in frequenza per vedere il picco in diverse posizioni del bilanciere.',
        'Premi ✎ sul pedale per vederne lo schema: l’induttore e i condensatori fissano il picco.',
      ],
    },
  ],
};

export const HELP: Readonly<Record<Locale, HelpContent>> = { en, it };
