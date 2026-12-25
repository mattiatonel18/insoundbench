# Insoundbench

Italiano · [English](README.md)

**[Insoundbench](https://mattiatonel18.github.io/insoundbench/)** è un simulatore open source, nel browser, di pedali per chitarra e basso. Disegni lo schema di un pedale, suoni il tuo strumento attraverso di esso in tempo reale e senti il suono cambiare mentre giri le manopole.

> **Stato:** pre-alpha, versione `0.8.0`. Puoi disegnare un circuito (con sottocircuiti, pannello frontale e importazione SPICE), suonarci attraverso in tempo reale una chitarra virtuale, una registrazione, un file o un ingresso dal vivo, e mettere più pedali in una pedaliera collegandoli con cavi di patch che colleghi tu. Tra gli esempi ci sono un fuzz, un booster a JFET, un overdrive a MOSFET e un wah con bilanciere. Resta in pre-alpha: non è ancora pronto per l'uso generale.

## Idea

1. Disegnare uno schema elettrico posizionando componenti e fili.
2. Raggruppare parti dello schema in sottocircuiti riutilizzabili.
3. Vedere il circuito come modulo "esterno": un pannello con manopole e interruttori collegati ai potenziometri e agli interruttori dello schema.
4. Suonare una chitarra reale o virtuale dentro il simulatore e sentire il circuito.

Forse in seguito (sospesa per ora): una sezione modulare in stile Eurorack, dove i circuiti creati diventano moduli collegabili con cavi di patch.

## Principi

- Funziona interamente nel browser, senza backend. Priorità al desktop (Chrome/Edge).
- Solver ad analisi nodale (MNA) in tempo reale, eseguito in un AudioWorklet.
- Ogni tipo di componente è un plugin (pin, parametri, simbolo, modello matematico).
- Alimentazione standard a 9 V; la polarizzazione a 4,5 V la costruisci tu, come in un pedale vero.

## Roadmap

| Fase | Obiettivo                                                                               |
| ---- | --------------------------------------------------------------------------------------- |
| 0    | Struttura del repository, CI, pagina vuota pubblicata, documento del formato JSON       |
| 1    | Solver MNA per resistenze, condensatori, sorgenti                                       |
| 2    | Diodi, OpAmp rail-to-rail, potenziometri, interruttori                                  |
| 3    | Editor di schemi                                                                        |
| 4    | Audio in tempo reale: ingresso scheda audio, chitarra virtuale, file audio, limitatore  |
| 5    | Pannello esterno generato automaticamente                                               |
| 5.1  | Banco di misura: sonde su qualsiasi nodo, oscilloscopio, spettro, risposta in frequenza |
| 6    | Sottocircuiti e importazione SPICE                                                      |
| 7    | Transistor, pedaliera (assiemi di pedali), importazione KiCad (dopo il MVP)             |
| 8    | Migliorie grafiche di tutta la pagina (milestone su GitHub)                             |
| 9    | Sezione modulare in stile Eurorack (idea sospesa per ora, da definire)                  |

## Struttura del repository

```
packages/core   modello dati, netlist, solver
packages/audio  AudioWorklet, sorgenti audio
packages/ui     editor di schemi e pannello
circuits/       circuiti d'esempio
docs/           formato dei file e API dei plugin
```

## Contribuire

Vedi [CONTRIBUTING.md](CONTRIBUTING.md) (in inglese) e il [Codice di condotta](CODE_OF_CONDUCT.md).

## Licenza

GPL-3.0-or-later. Vedi [LICENSE](LICENSE).

Le registrazioni di chitarra in `packages/ui/public/samples/` non fanno parte del programma: sono [DryGuitarSamples](https://github.com/mikeoliphant/DryGuitarSamples) di mikeoliphant, con licenza [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Insoundbench non usa nomi commerciali di pedali né copia la grafica di prodotti commerciali. I circuiti sono descritti solo dal loro comportamento elettrico.
