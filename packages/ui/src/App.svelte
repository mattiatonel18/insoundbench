<script lang="ts">
  import { coreKinds as coreOnlyKinds, corePlugins, importSpice, symbolMarkup } from './core';
  import type { CircuitFile, SubcircuitDefinition } from './core';
  import type { Schematic } from './editor';
  import {
    kindsWithSubcircuits,
    simulationCircuit,
    exposedControls,
    instanceParams,
    subcircuitId,
    subcircuitSymbol,
    usedSubcircuits,
  } from './subcircuit';
  import {
    closeDefinition,
    createSubcircuit,
    editOf,
    freshSubcircuitId,
    openDefinition,
    portCandidates,
    refitInstances,
    setExposed,
  } from './subcircuitEdit';
  import type { DefinitionEdit } from './subcircuitEdit';
  import {
    FileError,
    fromFile,
    parseFile,
    renamePanelTarget,
    toFile,
    type FileExtras,
  } from './file';
  import { solveOperatingPoint, type OperatingPoint } from './simulate';
  import {
    AudioSession,
    AudioStartError,
    AUDIO_FILE,
    TEST_TONE,
    WHITE_NOISE,
    VIRTUAL_GUITAR,
    type InputSource,
    canChooseOutput,
    listAudioDevices,
    type AudioDevice,
  } from './audioSession';
  import { findPorts } from './ports';
  import Panel from './Panel.svelte';
  import GuitarStrings from './GuitarStrings.svelte';
  import AppearanceEditor from './AppearanceEditor.svelte';
  import { sanitizeAppearance, skinFor } from './appearance';
  import PedalboardPanel from './PedalboardPanel.svelte';
  import PedalboardView from './PedalboardView.svelte';
  import {
    buildBoard,
    chainBoard,
    connectJacks,
    disconnectJacks,
    emptyBoard,
    keepControls,
    movePedal,
    placeNode,
    pedalLeds,
    removePedal,
    replacePedal,
  } from './pedalboard';
  import type { BoardState } from './pedalboard';
  import { loadExamples } from './examples';
  import HelpDialog from './HelpDialog.svelte';
  import MenuBar from './MenuBar.svelte';
  import { HELP } from './helpContent';
  import type { Menu, MenuItem } from './menu';
  import {
    GUITAR_SAMPLE,
    SAMPLE_COUNT,
    SAMPLE_LICENSE,
    SAMPLE_REPOSITORY,
    sampleUrl,
  } from './samples';
  import Logo from './Logo.svelte';
  import Icon from './Icon.svelte';
  import { SKINS, readSkin, resolveSkin, storeSkin } from './panelSkin';
  import {
    BUILTIN_THEMES,
    applyTheme,
    parseTheme,
    resolveTheme,
    themeFile,
    type ThemeChoice,
  } from './theme';
  import {
    readCustomThemes,
    readThemeChoice,
    storeCustomThemes,
    storeThemeChoice,
    withTheme,
  } from './themeStore';
  import { controlKey, panelControls, panelLights } from './panel';
  import { ledBrightness } from './led';
  import {
    applySettings,
    panelForFile,
    renameSetting,
    resetPositions,
    setDisplay,
    setLabel,
    setPosition,
    settingsFromPanel,
    type PanelSettings,
  } from './panelFile';
  import { diffCircuits } from './live';
  import {
    ScopeBuffer,
    TIME_PER_DIV,
    VOLTS_PER_DIV,
    captureReady,
    AutoScale,
    computeScopeView,
    type ScopeSettings,
  } from './scope';
  import { TRACE_COLORS, drawScope } from './scopeDraw';
  import {
    RESPONSE_MAX_FREQUENCY,
    measureResponsePoint,
    measureTone,
    type MeasureResult,
  } from './measure';
  import { findCorners, logSweep, type ResponsePoint } from './response';
  import { drawResponse } from './responseDraw';
  import { ratioToDb } from './spectrum';
  import { drawSpectrum } from './spectrumDraw';
  import {
    HOME,
    ZOOM_STEP,
    centre,
    fit,
    panBy,
    union,
    viewBox,
    visibleRect,
    wheelFactor,
    zoomAt,
    zoomPercent,
    type Rect,
    type Viewport,
  } from './viewport';
  import type { Oversampling } from './audio';
  import { formatSi } from './units';
  import {
    Editor,
    EditorController,
    analyze,
    componentBounds,
    emptySchematic,
    isValidNetName,
    junctionPoints,
    layoutLabels,
    moveWithWires,
    pinPosition,
    type Point,
  } from './editor';
  import {
    LOCALES,
    choiceLabel,
    componentName,
    componentTip,
    detectLocale,
    isLocale,
    issueText,
    paramLabel,
    readStoredLocale,
    storeLocale,
    translate,
    type Locale,
    type MessageKey,
  } from './i18n';

  import { controlFor, formatParam, paramValue, parseParam, summary } from './params';
  import { stepInSeries } from './units';
  import { fretOfKey } from './stringPick';
  import type { CircuitDefinition, ParamDefinition } from './core';

  const version = __APP_VERSION__;
  const languageNames: Record<Locale, string> = { it: 'Italiano', en: 'English' };
  const pluginByType = new Map(corePlugins.map((plugin) => [plugin.id, plugin]));

  let locale = $state<Locale>(detectLocale(readStoredLocale(), navigator.languages));
  let labelName = $state('out');
  let svgElement = $state<SVGSVGElement | null>(null);

  const t = (key: MessageKey, params?: Record<string, string>) => translate(locale, key, params);

  // The subcircuits of the open file (they come with it; the editor does not make them yet).
  let subcircuits = $state.raw<Record<string, SubcircuitDefinition>>({});
  const coreKinds = kindsWithSubcircuits(coreOnlyKinds, () => subcircuits);
  const simulated = () => {
    if (frames.length === 0) return simulationCircuit(editor.schematic, coreKinds, subcircuits);
    const top = topLevel();
    return simulationCircuit(top.schematic, kindsWithSubcircuits(coreOnlyKinds, () => top.table), top.table);
  };

  // The subcircuits that are open for editing, the outermost first: the drawing that was shown
  // before each was opened (`parent`), and what is edited of its definition.
  interface Frame {
    id: string;
    parent: Schematic;
    before: SubcircuitDefinition;
    edit: DefinitionEdit;
  }
  let frames = $state.raw<Frame[]>([]);
  const frame = $derived(frames.length === 0 ? null : (frames[frames.length - 1] ?? null));

  /** Closes the open subcircuits on a copy: the circuit of the top level as it would be now. */
  function topLevel(): { schematic: Schematic; table: Record<string, SubcircuitDefinition> } {
    const table: Record<string, SubcircuitDefinition> = { ...subcircuits };
    const kindsNow = kindsWithSubcircuits(coreOnlyKinds, () => table);
    let current = editor.schematic;
    for (let i = frames.length - 1; i >= 0; i -= 1) {
      const f = frames[i]!;
      const { definition } = closeDefinition(current, kindsNow, f.edit);
      current = refitInstances(f.parent, kindsNow, f.id, f.before, definition);
      table[f.id] = definition;
    }
    return { schematic: current, table };
  }
  /** The SVG of a part: its plugin's symbol, or the box of a subcircuit. */
  function symbolOf(type: string, params: Record<string, number | string | boolean>): string {
    const plugin = pluginByType.get(type);
    if (plugin !== undefined) return symbolMarkup(plugin, params);
    const id = subcircuitId(type);
    const def = id === null ? undefined : subcircuits[id];
    return def === undefined ? '' : subcircuitSymbol(def);
  }

  const editor = new Editor();
  const controller = new EditorController(editor, coreKinds);

  // The editor and the controller are plain objects: every change bumps `revision`, and the
  // values below are recomputed from it.
  let revision = $state(0);
  controller.subscribe(() => {
    revision++;
  });

  const paramsOf = (type: string) => pluginByType.get(type)?.params;
  /** The definition of the subcircuit an instance type refers to, if there is one. */
  const definitionOf = (type: string) => {
    const id = subcircuitId(type);
    return id === null ? undefined : subcircuits[id];
  };

  const paramInfo = (type: string, param: string) => {
    const sub = definitionOf(type);
    const def =
      sub === undefined
        ? pluginByType.get(type)?.params.find((p) => p.id === param)
        : instanceParams(sub, paramsOf).find((p) => p.id === param);
    return def === undefined ? undefined : { live: def.live === true, default: def.default };
  };

  const view = $derived.by(() => {
    void revision;
    const schematic = editor.schematic;
    const analysis = analyze(schematic, coreKinds);
    const unconnected = new Set(
      analysis.issues
        .filter((issue) => issue.code === 'pin-unconnected')
        .map((issue) => `${issue.component}.${issue.pin}`),
    );
    return {
      schematic,
      ports: findPorts(analysis.circuit),
      controls: panelControls(
        schematic,
        (type, param) => paramInfo(type, param)?.default,
        (type) => {
          const sub = definitionOf(type);
          return sub === undefined ? [] : exposedControls(sub);
        },
      ),
      issues: analysis.issues,
      nets: analysis.circuit.nets.map((net) => net.id).filter((id) => id !== 'gnd'),
      wireNet: analysis.wireNet,
      unconnected,
      junctions: junctionPoints(schematic, coreKinds),
    };
  });

  const state = $derived.by(() => {
    void revision;
    return {
      tool: controller.tool,
      selection: controller.selection,
      selected: new Set(controller.selected.map((i) => `${i.kind}:${i.id}`)),
      count: controller.selected.length,
      selectedComponents: controller.selected.some((i) => i.kind === 'component'),
      band: controller.band,
      wireStart: controller.wireStart,
      cursor: controller.cursor,
      drag: controller.drag,
      textDrag: controller.textDrag,
      canUndo: editor.canUndo,
      canRedo: editor.canRedo,
    };
  });

  $effect(() => {
    document.documentElement.lang = locale;
  });

  // Saving and opening. `extras` is what the file has that the editor does not edit.
  let circuitName = $state('Untitled');
  let extras = $state.raw<FileExtras>({});
  // What the panel keeps in the file: the label and the place of each control.
  let panelSettings = $state<PanelSettings>({});
  let editingPanel = $state(false);
  // How the panel is drawn: chosen in this browser, not saved in the circuit file.
  let skinId = $state(readSkin());
  const skin = $derived(resolveSkin(skinId));
  const panelView = $derived(applySettings(view.controls, panelSettings));
  let fileInput = $state<HTMLInputElement | null>(null);
  let fileMessage = $state<{ kind: 'error' | 'info'; text: string } | null>(null);
  let result = $state<OperatingPoint | null>(null);

  const hasErrors = $derived(view.issues.some((issue) => issue.severity === 'error'));

  function confirmDiscard(key: MessageKey): boolean {
    return editor.schematic.components.length === 0 || window.confirm(t(key));
  }

  function newCircuit() {
    if (!confirmDiscard('file.confirmNew')) return;
    editingPart = null;
    pedalDraft = null;
    resetCircuit();
  }

  /** An empty circuit in the editor, without asking. */
  function resetCircuit() {
    void stopSound();
    isBoard = false;
    frames = [];
    editor.load(emptySchematic);
    subcircuits = {};
    extras = {};
    panelSettings = {};
    editingPanel = false;
    circuitName = 'Untitled';
    fileMessage = null;
    result = null;
  }

  /** Opens the subcircuit of the selected instance: its inside is drawn, to edit. */
  function openSubcircuit() {
    const instance = selected;
    const def = instance === null || instance === undefined ? undefined : definitionOf(instance.type);
    const id = instance === null || instance === undefined ? null : subcircuitId(instance.type);
    if (def === undefined || id === null) return;
    void stopSound();
    const inner = openDefinition(def, extras.otherLayouts?.[id], coreKinds);
    frames = [...frames, { id, parent: editor.schematic, before: def, edit: editOf(def) }];
    controller.setSelected([]);
    editingPanel = false;
    renameError = null;
    editor.load(inner);
  }

  /** Closes the open subcircuit: its definition takes what was drawn, and the drawing before it comes back. */
  function closeSubcircuit() {
    const open = frame;
    if (open === null) return;
    const { definition, layout } = closeDefinition(editor.schematic, coreKinds, open.edit);
    const fitted = refitInstances(open.parent, coreKinds, open.id, open.before, definition);
    subcircuits = { ...subcircuits, [open.id]: definition };
    extras = { ...extras, otherLayouts: { ...extras.otherLayouts, [open.id]: layout } };
    frames = frames.slice(0, -1);
    controller.setSelected([]);
    renameError = null;
    editor.load(fitted);
  }

  /** Closes all the open subcircuits (before the file is saved, for example). */
  function closeAllSubcircuits() {
    while (frames.length > 0) closeSubcircuit();
  }

  function editFrame(change: (edit: DefinitionEdit) => DefinitionEdit) {
    if (frames.length === 0) return;
    frames = frames.map((f, i) => (i === frames.length - 1 ? { ...f, edit: change(f.edit) } : f));
  }

  const candidates = $derived.by(() => {
    void revision;
    return frame === null ? [] : portCandidates(editor.schematic, coreKinds, frame.edit.ports);
  });

  const isExposed = (component: string, param: string) =>
    frame?.edit.params.some((p) => p.component === component && p.param === param) === true;

  /** Makes the parameter of a part of the open subcircuit visible, or not, on its instances. */
  function onExpose(component: string, param: string, label: string, on: boolean) {
    editFrame((edit) => ({
      ...edit,
      params: setExposed(edit.params, component, param, on, `${component} ${label}`),
    }));
  }

  /** Makes a subcircuit of the selected parts: asks its name, and an instance takes their place. */
  function onMakeSubcircuit() {
    const name = window.prompt(t('subcircuit.namePrompt'), t('subcircuit.defaultName'))?.trim();
    if (name === undefined || name === '') return;
    const id = freshSubcircuitId(name, subcircuits);
    let instance = '';
    const done = controller.replaceSelection((s, items) => {
      const made = createSubcircuit(s, coreKinds, items, { id, name });
      if (made === null) return null;
      subcircuits = { ...subcircuits, [id]: made.definition };
      extras = { ...extras, otherLayouts: { ...extras.otherLayouts, [id]: made.layout } };
      instance = made.instance;
      return { schematic: made.schematic, select: [{ kind: 'component', id: made.instance }] };
    });
    if (done) fileMessage = { kind: 'info', text: t('subcircuit.made', { name, instance }) };
  }

  /** The circuit in the editor as a file (the pedal that is being drawn). */
  function currentFile(): CircuitFile {
    closeAllSubcircuits();
    const panel = panelForFile(view.controls, panelSettings, extras.panel);
    const used = usedSubcircuits(editor.schematic.components, subcircuits);
    const kept = { ...extras };
    delete kept.subcircuits;
    if (kept.otherLayouts !== undefined) {
      kept.otherLayouts = Object.fromEntries(
        Object.entries(kept.otherLayouts).filter(([id]) => id in used),
      );
    }
    return toFile(editor.schematic, coreKinds, {
      ...kept,
      ...(Object.keys(used).length === 0 ? {} : { subcircuits: used }),
      ...(panel === undefined ? {} : { panel }),
      meta: { ...extras.meta, name: circuitName.trim() || 'Untitled' },
    });
  }

  function saveCircuit() {
    const file = currentFile();
    const blob = new Blob([JSON.stringify(file, null, 2) + '\n'], { type: 'application/json' });
    const link = document.createElement('a');
    const base = (file.meta.name || 'circuit').replace(/[^\p{L}\p{N}_-]+/gu, '-').toLowerCase();
    link.href = URL.createObjectURL(blob);
    link.download = `${base}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  /** Opens a circuit file: the circuit, its subcircuits and its panel replace what is shown. */
  function openCircuitFile(
    file: CircuitFile,
    message?: { kind: 'error' | 'info'; text: string },
    options: { confirm?: boolean } = {},
  ): boolean {
    // The subcircuits are needed to read the file; the old ones come back if it is not opened.
    const previous = subcircuits;
    subcircuits = { ...file.subcircuits };
    let opened: ReturnType<typeof fromFile>;
    try {
      opened = fromFile(file, coreKinds);
    } catch (error) {
      subcircuits = previous;
      throw error;
    }
    if (options.confirm !== false && !confirmDiscard('file.confirmOpen')) {
      subcircuits = previous;
      return false;
    }
    void stopSound();
    isBoard = false;
    frames = [];
    editor.load(opened.schematic);
    extras = opened.extras;
    panelSettings = settingsFromPanel(opened.extras.panel);
    editingPanel = false;
    circuitName = file.meta.name;
    result = null;
    fileMessage = message ?? (opened.redrawn ? { kind: 'info', text: t('file.redrawn') } : null);
    return true;
  }

  // The pedalboard is an assembly of pedals, and a pedal is a part: the editor holds one of them.
  let board = $state<BoardState>(emptyBoard);
  /** The circuit in the editor is the board (the pedalboard mode); otherwise it is a pedal. */
  let isBoard = $state(false);
  /** The pedal that was in the editor when the board was opened, put back when it is closed. */
  let pedalDraft = $state.raw<CircuitFile | null>(null);
  /** The id of the pedal of the board that the editor holds (to apply or discard), if any. */
  let editingPart = $state<string | null>(null);

  /** The parameters of a pedal in the open circuit, if that circuit is the board. */
  function boardParams(id: string) {
    if (!isBoard) return undefined;
    const part = editor.schematic.components.find((c) => c.id === id);
    return part !== undefined && part.type.startsWith('sub:') ? part.params : undefined;
  }

  /** Builds the circuit of the board and opens it. Gives the text of the problem, or nothing. */
  function rebuildBoard(keep: boolean): string | null {
    const state = keep ? keepControls(board, boardParams) : board;
    const built = buildBoard(state, t('board.title'));
    if (!built.ok) return t('board.failed', { problems: built.issues.slice(0, 2).join(' · ') });
    board = state;
    try {
      if (openCircuitFile(built.value, { kind: 'info', text: t('board.opened') }, { confirm: false })) {
        isBoard = true;
      }
    } catch {
      return t('board.unreadable');
    }
    return null;
  }

  /**
   * The pedalboard mode. The pedal in the editor is kept to be put back; a pedal that was being
   * edited from the board is applied to it first.
   */
  function enterBoard(): string | null {
    if (isBoard) return null;
    if (editingPart !== null) {
      const applied = replacePedal(board, editingPart, currentFile());
      if (!applied.ok) {
        return t('part.invalid', { problems: applied.issues.slice(0, 2).join(' · ') });
      }
      board = applied.value;
      editingPart = null;
    } else {
      pedalDraft = editor.schematic.components.length > 0 ? currentFile() : null;
    }
    const problem = rebuildBoard(false);
    if (problem !== null && pedalDraft === null) resetCircuit();
    return problem;
  }

  /** The pedal mode: the pedal that was in the editor comes back. */
  function enterPedal() {
    if (!isBoard) return;
    keepBoardControls();
    const draft = pedalDraft;
    pedalDraft = null;
    if (draft === null) resetCircuit();
    else openCircuitFile(draft, undefined, { confirm: false });
  }

  function keepBoardControls() {
    board = keepControls(board, boardParams);
  }

  /** Opens the circuit of a pedal of the board in the editor, to change it (the part of the assembly). */
  function editBoardPedal(id: string) {
    const entry = board.entries.find((e) => e.id === id);
    if (entry === undefined) return;
    keepBoardControls();
    if (openCircuitFile(entry.file, undefined, { confirm: false })) editingPart = id;
  }

  let pedalFileInput = $state<HTMLInputElement | null>(null);
  let updateTarget: string | null = null;

  /** Asks for a circuit file to put in place of the pedal `id` (the part changed on disk). */
  function askPedalFile(id: string) {
    updateTarget = id;
    pedalFileInput?.click();
  }

  async function onPedalFileChosen(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    input.value = '';
    const id = updateTarget;
    updateTarget = null;
    if (!chosen || id === null) return;
    try {
      const replaced = replacePedal(keepControls(board, boardParams), id, parseFile(await chosen.text()));
      if (!replaced.ok) {
        fileMessage = {
          kind: 'error',
          text: t('part.invalid', { problems: replaced.issues.slice(0, 2).join(' · ') }),
        };
        return;
      }
      board = replaced.value;
      onBoardEdit(false);
      fileMessage = { kind: 'info', text: t('part.updated', { name: id }) };
    } catch {
      fileMessage = { kind: 'error', text: t('file.error.read') };
    }
  }

  /** Leaves the pedal that was edited from the board as it was. */
  function discardPart() {
    editingPart = null;
    const problem = rebuildBoard(false);
    if (problem !== null) fileMessage = { kind: 'error', text: problem };
  }

  /** A change in the chain or the guitar builds the board again, if it is the one that is open. */
  function onBoardEdit(keep: boolean) {
    if (!isBoard) return;
    const problem = rebuildBoard(keep);
    if (problem !== null) fileMessage = { kind: 'error', text: problem };
  }

  function moveBoardPedal(id: string, delta: number) {
    board = movePedal(keepControls(board, boardParams), id, delta);
    onBoardEdit(false);
  }

  /** The first time a box is dragged, all of them are fixed where they are. */
  function placeBoardNodes(places: Record<string, { x: number; y: number }>) {
    board = { ...board, places };
  }

  function placeBoardNode(id: string, at: { x: number; y: number }) {
    board = placeNode(board, id, at);
  }

  function connectBoardJacks(from: string, to: string) {
    const made = connectJacks(keepControls(board, boardParams), from, to);
    if (!made.ok) {
      fileMessage = { kind: 'error', text: made.issues[0] ?? '' };
      return;
    }
    board = made.value;
    onBoardEdit(false);
  }

  function disconnectBoardJacks(from: string, to: string) {
    board = disconnectJacks(keepControls(board, boardParams), from, to);
    onBoardEdit(false);
  }

  function chainBoardPedals() {
    board = chainBoard(keepControls(board, boardParams));
    onBoardEdit(false);
  }

  function arrangeBoard() {
    const { places, ...rest } = board;
    void places;
    board = rest;
  }

  function removeBoardPedal(id: string) {
    board = removePedal(keepControls(board, boardParams), id);
    onBoardEdit(false);
  }

  function guitarSummary(state: BoardState): string {
    const parts = [
      state.guitarResistance > 0 ? `${state.guitarResistance} Ω` : '',
      state.coilOn && state.guitarInductance > 0 ? `${state.guitarInductance} H` : '',
      state.cableOn && state.guitarCapacitance > 0
        ? `${Math.round(state.guitarCapacitance * 1e12)} pF`
        : '',
    ].filter((p) => p !== '');
    return parts.length === 0 ? t('board.view.ideal') : parts.join(' · ');
  }

  async function onFileChosen(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    input.value = ''; // so the same file can be chosen again
    if (!chosen) return;
    try {
      openCircuitFile(parseFile(await chosen.text()));
    } catch (error) {
      const text =
        error instanceof FileError
          ? t(`file.error.${error.code}` as MessageKey, { detail: error.detail })
          : t('file.error.read');
      fileMessage = { kind: 'error', text };
    }
  }

  const examples = loadExamples();

  let spiceInput = $state<HTMLInputElement | null>(null);

  /** Imports a SPICE netlist: the circuit it describes is opened, or what is the matter is said. */
  async function onSpiceChosen(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    const imported = importSpice(await chosen.text());
    const lines = (list: { line: number; message: string }[], max: number) =>
      list
        .slice(0, max)
        .map((i) => `${t('spice.line', { line: String(i.line) })}: ${i.message}`)
        .join(' · ') + (list.length > max ? ` (+${list.length - max})` : '');
    if (!imported.ok) {
      fileMessage = {
        kind: 'error',
        text: t('spice.failed', { problems: lines(imported.issues, 3) }),
      };
      return;
    }
    const text =
      imported.warnings.length === 0
        ? t('spice.imported')
        : t('spice.importedWarnings', { warnings: lines(imported.warnings, 3) });
    try {
      openCircuitFile(imported.file, { kind: 'info', text });
    } catch {
      fileMessage = { kind: 'error', text: t('file.error.read') };
    }
  }

  // Themes: the one chosen (or the system's), and the ones loaded from files in this browser.
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  let systemIsDark = $state(systemDark.matches);
  let themeChoice = $state<ThemeChoice>(readThemeChoice());
  let customThemes = $state(readCustomThemes());
  let themeInput = $state<HTMLInputElement | null>(null);
  const theme = $derived(resolveTheme(themeChoice, systemIsDark, customThemes));

  $effect(() => {
    const listener = (event: MediaQueryListEvent) => {
      systemIsDark = event.matches;
    };
    systemDark.addEventListener('change', listener);
    return () => systemDark.removeEventListener('change', listener);
  });

  $effect(() => {
    applyTheme(document.documentElement, theme);
  });

  const themeName = (id: string, name: string) =>
    BUILTIN_THEMES.some((builtin) => builtin.id === id) ? t(`theme.${id}` as MessageKey) : name;

  function setTheme(id: string) {
    themeChoice = id;
    storeThemeChoice(themeChoice);
  }

  async function onThemeFileChosen(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    const text = await chosen.text();
    const parsed = parseTheme(text);
    if (!parsed.ok) {
      fileMessage = {
        kind: 'error',
        text: t(`theme.error.${parsed.reason}` as MessageKey, { token: parsed.token ?? '' }),
      };
      return;
    }
    customThemes = withTheme(customThemes, parsed.theme);
    // The themes are stored as the text of their files (the new one replaces one with its id).
    storeCustomThemes(customThemes.map((custom) => themeFile(custom)));
    themeChoice = parsed.theme.id;
    storeThemeChoice(themeChoice);
    fileMessage = { kind: 'info', text: t('theme.loaded', { name: parsed.theme.name }) };
  }

  function exportTheme() {
    const blob = new Blob([themeFile(theme)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${theme.id}.theme.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  // Sound. The circuit that plays is kept to see what changes while it plays.
  let session: AudioSession | null = null;
  let playedCircuit: CircuitDefinition | null = null;
  let playing = $state(false);
  let starting = $state(false);
  let oversampling = $state<Oversampling>(2);
  let audioMessage = $state<{ kind: 'error' | 'info'; text: string } | null>(null);
  let failedSteps = $state(0);
  // Brightness 0 to 1 of the LEDs of the panel, from the currents the engine reports.
  let ledLevels = $state<Record<string, number>>({});
  let totalSteps = $state(0);
  let inputGain = $state(1);
  let volume = $state(0.5);
  let inputs = $state<AudioDevice[]>([]);
  let outputs = $state<AudioDevice[]>([]);
  let inputDevice = $state('');
  let audioFile = $state<File | null>(null);
  let sampleNumber = $state(1);
  const STRINGS = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'];

  // The fret that is pressed on the virtual guitar, and what moves on the screen when it is played.
  let fret = $state(0);
  let pluckCounts = $state<number[]>([]);
  let strumming = $state(false);

  function pluck(string: number, velocity = 0.8) {
    pluckCounts[string] = (pluckCounts[string] ?? 0) + 1;
    session?.pluck(string, velocity, fret);
  }

  function strum() {
    strumming = true;
    setTimeout(() => (strumming = false), 350);
    STRINGS.forEach((_, string) => setTimeout(() => pluck(string, 0.7), string * 35));
  }

  // The digits 1 to 6 pluck the strings of the virtual guitar; the bottom row of letters (Z X C V B
  // N M , . /) presses the frets 0 to 9.
  $effect(() => {
    if (!playing || inputDevice !== VIRTUAL_GUITAR) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, select, textarea') || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const string = '123456'.indexOf(event.key);
      if (string >= 0) pluck(string);
      const pressed = event.shiftKey ? -1 : fretOfKey(event.key);
      if (pressed >= 0) fret = pressed;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** The source for the input; nothing if a file is needed and not chosen; `unreadable` if it failed. */
  async function inputSource(): Promise<InputSource | null | 'unreadable'> {
    if (inputDevice === TEST_TONE) return { kind: 'tone' };
    if (inputDevice === WHITE_NOISE) return { kind: 'noise' };
    if (inputDevice === VIRTUAL_GUITAR) return { kind: 'guitar' };
    if (inputDevice === GUITAR_SAMPLE) {
      try {
        const response = await fetch(sampleUrl(sampleNumber));
        if (!response.ok) return 'unreadable';
        return { kind: 'file', data: await response.arrayBuffer() };
      } catch {
        return 'unreadable';
      }
    }
    if (inputDevice === AUDIO_FILE) {
      if (audioFile === null) return null;
      return { kind: 'file', data: await audioFile.arrayBuffer() };
    }
    return { kind: 'mic', deviceId: inputDevice };
  }
  let outputDevice = $state('');
  const chooseOutput = canChooseOutput();

  async function refreshDevices() {
    try {
      const devices = await listAudioDevices();
      inputs = devices.inputs;
      outputs = devices.outputs;
    } catch {
      // The list is only a convenience: the default devices still work.
    }
  }

  $effect(() => {
    void refreshDevices();
    const media = navigator.mediaDevices;
    media?.addEventListener('devicechange', refreshDevices);
    return () => media?.removeEventListener('devicechange', refreshDevices);
  });

  // The levels change the sound without stopping it.
  $effect(() => {
    const levels = { inputScale: inputGain, outputScale: volume };
    if (playing) session?.setLevels(levels);
  });

  function deviceName(device: AudioDevice, index: number): string {
    return device.label === '' ? `${t('audio.device')} ${index + 1}` : device.label;
  }

  function audioErrorText(code: string, message: string): string {
    if (code === 'unknown-net') return t('audio.noOutput');
    const known = [
      'singular',
      'no-convergence',
      'no-worklet',
      'mic-denied',
      'mic-missing',
      'mic-unavailable',
      'file-error',
    ];
    if (known.includes(code)) {
      return t(`audio.error.${code}` as MessageKey);
    }
    return t('audio.error.other', { message });
  }

  async function play() {
    if (starting || playing) return;
    const circuit = simulated();
    const ports = findPorts(circuit);
    if (ports.output === null) {
      audioMessage = { kind: 'error', text: t('audio.noOutput') };
      return;
    }
    const source = ports.input === null ? undefined : await inputSource();
    if (source === 'unreadable') {
      audioMessage = { kind: 'error', text: t('audio.error.file-error') };
      return;
    }
    if (source === null) {
      audioMessage = { kind: 'error', text: t('audio.error.no-file') };
      return;
    }
    const lights = [
      ...panelLights(view.controls),
      ...(isBoard ? board.entries.flatMap((e) => pedalLeds(e).map((l) => l.component)) : []),
    ];
    ledLevels = {};
    starting = true;
    audioMessage = null;
    failedSteps = 0;
    totalSteps = 0;
    try {
      session = await AudioSession.start(
        {
          load: {
            circuit,
            output: ports.output,
            oversampling,
            inputScale: inputGain,
            outputScale: volume,
            ...(lights.length === 0 ? {} : { lights }),
            ...(ports.input === null ? {} : { input: ports.input }),
          },
          ...(source === undefined ? {} : { source }),
          outputDeviceId: outputDevice,
        },
        {
          onStats(failed, total, amps) {
            failedSteps = failed;
            totalSteps = total;
            if (amps !== undefined) {
              ledLevels = Object.fromEntries(
                Object.entries(amps).map(([id, current]) => [id, ledBrightness(current)]),
              );
            }
          },
          onError(code, message) {
            audioMessage = { kind: 'error', text: audioErrorText(code, message) };
          },
          onScope(nets, startSample, data) {
            if (scopeMode === 'frozen') return;
            scopeBuffer?.push(nets, startSample, data);
            if (
              scopeMode === 'single' &&
              scopeBuffer !== null &&
              captureReady(scopeBuffer, scopeSettings(), scopeRate)
            ) {
              scopeMode = 'frozen';
            }
            scopeDirty = true;
          },
        },
      );
      scopeRate = session.sampleRate;
      scopeBuffer = new ScopeBuffer(Math.ceil(scopeRate * SCOPE_SECONDS));
      scopeDirty = true;
      playedCircuit = circuit;
      playing = true;
      void refreshDevices(); // the names of the devices are known once the microphone is allowed
    } catch (error) {
      const failure = error instanceof AudioStartError ? error : null;
      audioMessage = {
        kind: 'error',
        text: audioErrorText(failure?.code ?? 'audio', failure?.message ?? String(error)),
      };
    } finally {
      starting = false;
    }
  }

  async function stopSound(message: string | null = null) {
    const current = session;
    session = null;
    playedCircuit = null;
    playing = false;
    scopeBuffer = null;
    scopeMode = 'run';
    scopeDirty = true;
    audioMessage = message === null ? null : { kind: 'info', text: message };
    await current?.stop();
  }

  // While playing: knobs and switches go to the engine, any other change stops the sound.
  $effect(() => {
    void revision;
    const current = session;
    const before = playedCircuit;
    if (!playing || current === null || before === null) return;
    const next = simulated();
    const change = diffCircuits(before, next, paramInfo);
    if (change.kind === 'same') return;
    if (change.kind === 'params') {
      for (const c of change.changes) current.setParam(c.component, c.param, c.value);
      playedCircuit = next;
    } else {
      void stopSound(t('audio.restart'));
    }
  });

  // Oscilloscope. The nets watched go to the engine; its frames fill the buffer, and the screen is
  // drawn again (at most once per display frame) when there is something new.
  const MAX_PROBES = 8;
  const SCOPE_SECONDS = 0.5;
  let scopeNets = $state<string[]>([]);
  let timePerDiv = $state<number>(0.002);
  let voltsPerDiv = $state<number | 'auto'>('auto');
  let coupling = $state<'dc' | 'ac'>('dc');
  let triggerEdge = $state<'off' | 'rising' | 'falling'>('rising');
  let triggerLevel = $state(0);
  let scopeNote = $state<MessageKey | null>(null);
  let scopeCanvas = $state<HTMLCanvasElement | null>(null);
  let scopeReadout = $state<{ net: string; peakToPeak: number; mean: number; rms: number }[]>([]);
  let scopeTriggered = $state(true);
  let scopeVolts = $state(1);
  let scopeBuffer: ScopeBuffer | null = null;
  let scopeRate = 48000;
  let scopeDirty = true;
  // `run`: the screen follows the signals. `single`: waiting for the trigger to freeze it.
  // `frozen`: the screen keeps the last capture (the settings still apply to it).
  let scopeMode = $state<'run' | 'single' | 'frozen'>('run');

  const scopeSettings = (): ScopeSettings => ({
    timePerDiv,
    voltsPerDiv,
    coupling,
    trigger: { edge: triggerEdge, level: triggerLevel },
  });

  function toggleFreeze() {
    scopeMode = scopeMode === 'frozen' ? 'run' : 'frozen';
    scopeDirty = true;
  }

  function armSingle() {
    scopeBuffer?.clear();
    scopeMode = 'single';
    scopeDirty = true;
  }

  // With the trigger off there is nothing to wait for: a wait for it ends.
  $effect(() => {
    if (triggerEdge === 'off' && scopeMode === 'single') scopeMode = 'run';
  });

  // New nets to watch: the capture is not of them any more.
  $effect(() => {
    void probeKey;
    scopeMode = 'run';
  });

  // Only the nets the circuit has now; a joined text, so that a knob turned while playing (which
  // makes a new list each time) does not send the same probes again.
  const probeKey = $derived(scopeNets.filter((net) => view.nets.includes(net)).join('\n'));
  const activeNets = $derived(probeKey === '' ? [] : probeKey.split('\n'));

  const selectedWireNet = $derived.by(() => {
    const selection = state.selection;
    if (selection?.kind !== 'wire') return null;
    const net = view.wireNet.get(selection.id);
    return net === undefined || net === 'gnd' ? null : net;
  });

  function toggleNet(net: string) {
    scopeNote = null;
    if (scopeNets.includes(net)) scopeNets = scopeNets.filter((n) => n !== net);
    else if (activeNets.length >= MAX_PROBES) scopeNote = 'scope.tooMany';
    else scopeNets = [...scopeNets, net];
  }

  function addSelectedWire() {
    if (selectedWireNet !== null && !activeNets.includes(selectedWireNet)) {
      toggleNet(selectedWireNet);
    }
  }

  $effect(() => {
    const nets = probeKey === '' ? [] : probeKey.split('\n');
    if (playing) session?.setProbes(nets);
  });

  // Changing a setting draws the screen again.
  $effect(() => {
    void [timePerDiv, voltsPerDiv, coupling, triggerEdge, triggerLevel];
    autoScale.reset();
    scopeDirty = true;
  });

  const autoScale = new AutoScale();

  function drawScopeScreen(canvas: HTMLCanvasElement, now: number, lastReadout: number): number {
    const width = Math.round(canvas.clientWidth);
    const height = Math.round(canvas.clientHeight);
    const context = canvas.getContext('2d');
    if (width < 2 || height < 2 || context === null) return lastReadout;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const settings = scopeSettings();
    const screen =
      scopeBuffer === null
        ? null
        : computeScopeView(scopeBuffer, settings, scopeRate, width, { scale: autoScale, now });
    drawScope(context, width, height, screen, settings.trigger);
    if (now - lastReadout < 150) return lastReadout;
    scopeTriggered = screen?.triggered ?? true;
    scopeVolts = screen?.voltsPerDiv ?? 1;
    scopeReadout =
      screen?.traces.map((trace) => ({
        net: trace.net,
        peakToPeak: trace.measurement.peakToPeak,
        mean: trace.measurement.mean,
        rms: trace.measurement.rms,
      })) ?? [];
    return now;
  }

  $effect(() => {
    const canvas = scopeCanvas;
    if (canvas === null) return;
    let frame = 0;
    let lastReadout = -Infinity;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (!scopeDirty) return;
      scopeDirty = false;
      lastReadout = drawScopeScreen(canvas, now, lastReadout);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  });

  // Spectrum and distortion: one measurement at a time, run on request (it takes a fraction of a
  // second, so the page waits for it).
  let spectrumFrequency = $state(1000);
  let spectrumAmplitude = $state(0.1);
  let spectrumRunning = $state(false);
  let spectrumResult = $state<MeasureResult | null>(null);
  let spectrumCanvas = $state<HTMLCanvasElement | null>(null);

  async function measureSpectrum() {
    if (spectrumRunning) return;
    spectrumRunning = true;
    // Let the page show "Measuring…" before the calculation holds it.
    await new Promise((resolve) => setTimeout(resolve, 20));
    try {
      spectrumResult = measureTone(simulated(), {
        frequency: spectrumFrequency,
        amplitude: spectrumAmplitude,
        oversampling,
      });
    } finally {
      spectrumRunning = false;
    }
  }

  function spectrumErrorText(reason: Extract<MeasureResult, { ok: false }>['reason']): string {
    if (reason === 'no-input') return t('spectrum.noInput');
    if (reason === 'no-output') return t('audio.noOutput');
    return t(`spectrum.error.${reason}` as MessageKey);
  }

  const percent = (ratio: number) => `${Number((ratio * 100).toPrecision(3))} %`;
  const decibels = (db: number) => (Number.isFinite(db) ? `${db.toFixed(1)} dB` : '−∞ dB');

  function drawSpectrumScreen(canvas: HTMLCanvasElement, result: MeasureResult | null) {
    const width = Math.round(canvas.clientWidth);
    const height = Math.round(canvas.clientHeight);
    const context = canvas.getContext('2d');
    if (width < 2 || height < 2 || context === null) return;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (result?.ok) {
      drawSpectrum(context, width, height, result.spectrum, result.analysis.harmonics);
    } else {
      drawSpectrum(context, width, height, null);
    }
  }

  // The side panel (controls, sound, checks): shown or hidden, and remembered in this browser.
  let sidebarOpen = $state(true);

  // Which measuring instruments are shown (View > Measure), and the help window.
  let showScope = $state(true);
  let showSpectrum = $state(true);
  let showResponse = $state(true);
  let helpOpen = $state(false);
  let helpTopic = $state('about');

  function showHelp(topic: string) {
    helpTopic = topic;
    helpOpen = true;
  }

  const DOCS_URL = 'https://github.com/mattiatonel18/insoundbench/tree/main/docs';

  const radio = (
    id: string,
    label: string,
    checked: boolean,
    onselect: () => void,
    disabled = false,
  ): MenuItem => ({ kind: 'check', radio: true, id, label, checked, onselect, disabled });

  const menus: Menu[] = $derived([
    {
      id: 'file',
      label: t('menu.file'),
      items: [
        { kind: 'action', id: 'file.new', label: t('file.new'), onselect: newCircuit },
        { kind: 'action', id: 'file.open', label: t('file.open'), onselect: () => fileInput?.click() },
        { kind: 'action', id: 'file.save', label: t('file.save'), onselect: saveCircuit },
        { kind: 'separator' },
        {
          kind: 'action',
          id: 'file.importSpice',
          label: t('file.importSpice'),
          onselect: () => spiceInput?.click(),
        },
      ],
    },
    {
      id: 'edit',
      label: t('menu.edit'),
      items: [
        {
          kind: 'action',
          id: 'edit.undo',
          label: t('action.undo'),
          hint: 'Ctrl+Z',
          disabled: !state.canUndo,
          onselect: () => editor.undo(),
        },
        {
          kind: 'action',
          id: 'edit.redo',
          label: t('action.redo'),
          disabled: !state.canRedo,
          onselect: () => editor.redo(),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          id: 'edit.rotate',
          label: t('action.rotate'),
          hint: 'R',
          disabled: state.count === 0,
          onselect: () => controller.rotateSelection(),
        },
        {
          kind: 'action',
          id: 'edit.mirror',
          label: t('action.mirror'),
          hint: 'M',
          disabled: state.count === 0,
          onselect: () => controller.mirrorSelection(),
        },
        { kind: 'separator' },
        {
          kind: 'action',
          id: 'edit.makeSubcircuit',
          label: t('action.makeSubcircuit'),
          disabled: !state.selectedComponents,
          onselect: onMakeSubcircuit,
        },
        {
          kind: 'action',
          id: 'edit.openSubcircuit',
          label: t('action.openSubcircuit'),
          disabled: !selected || definitionOf(selected.type) === undefined,
          onselect: openSubcircuit,
        },
        { kind: 'separator' },
        {
          kind: 'action',
          id: 'edit.delete',
          label: t('action.delete'),
          hint: 'Del',
          disabled: state.count === 0,
          onselect: () => controller.deleteSelection(),
        },
      ],
    },
    {
      id: 'simulation',
      label: t('menu.simulation'),
      items: [
        playing
          ? { kind: 'action', id: 'sim.stop', label: t('audio.stop'), onselect: () => void stopSound() }
          : {
              kind: 'action',
              id: 'sim.play',
              label: starting ? t('audio.starting') : t('audio.play'),
              disabled: hasErrors || starting,
              onselect: () => void play(),
            },
        { kind: 'separator' },
        {
          kind: 'submenu',
          id: 'sim.oversampling',
          label: t('audio.oversampling'),
          items: ([1, 2, 4] as const).map((factor) =>
            radio(
              `sim.oversampling.${factor}`,
              `${factor}x`,
              oversampling === factor,
              () => (oversampling = factor),
              playing || starting,
            ),
          ),
        },
        {
          kind: 'submenu',
          id: 'sim.input',
          label: t('audio.inputDevice'),
          disabled: view.ports.input === null,
          items: [
            ...(
              [
                ['', t('audio.defaultDevice')],
                [VIRTUAL_GUITAR, t('audio.guitar')],
                [GUITAR_SAMPLE, t('audio.sample')],
                [AUDIO_FILE, t('audio.file')],
                [TEST_TONE, t('audio.testTone')],
                [WHITE_NOISE, t('audio.whiteNoise')],
              ] as const
            ).map(([id, label]) =>
              radio(`sim.input.${id || 'default'}`, label, inputDevice === id, () => (inputDevice = id), playing || starting),
            ),
            ...(inputs.length > 0 ? [{ kind: 'separator' } as MenuItem] : []),
            ...inputs.map((device, index) =>
              radio(
                `sim.input.device.${device.id}`,
                deviceName(device, index),
                inputDevice === device.id,
                () => (inputDevice = device.id),
                playing || starting,
              ),
            ),
          ],
        },
        {
          kind: 'submenu',
          id: 'sim.output',
          label: t('audio.outputDevice'),
          disabled: !chooseOutput,
          items: [
            radio('sim.output.default', t('audio.defaultDevice'), outputDevice === '', () => (outputDevice = ''), playing || starting),
            ...outputs.map((device, index) =>
              radio(
                `sim.output.device.${device.id}`,
                deviceName(device, index),
                outputDevice === device.id,
                () => (outputDevice = device.id),
                playing || starting,
              ),
            ),
          ],
        },
      ],
    },
    {
      id: 'view',
      label: t('menu.view'),
      items: [
        radio('view.pedal', t('mode.pedal'), !isBoard, enterPedal),
        radio('view.board', t('mode.board'), isBoard, () => {
          const problem = enterBoard();
          if (problem !== null) fileMessage = { kind: 'error', text: problem };
        }),
        { kind: 'separator' },
        {
          kind: 'submenu',
          id: 'view.theme',
          label: t('theme.label'),
          items: [
            radio('view.theme.auto', t('theme.auto'), themeChoice === 'auto', () => setTheme('auto')),
            ...BUILTIN_THEMES.map((builtin) =>
              radio(
                `view.theme.${builtin.id}`,
                themeName(builtin.id, builtin.name),
                themeChoice === builtin.id,
                () => setTheme(builtin.id),
              ),
            ),
            ...customThemes.map((custom) =>
              radio(`view.theme.${custom.id}`, custom.name, themeChoice === custom.id, () => setTheme(custom.id)),
            ),
            { kind: 'separator' },
            { kind: 'action', id: 'view.theme.load', label: t('theme.load'), onselect: () => themeInput?.click() },
            { kind: 'action', id: 'view.theme.export', label: t('theme.export'), onselect: exportTheme },
          ],
        },
        {
          kind: 'submenu',
          id: 'view.measure',
          label: t('menu.measure'),
          items: [
            { kind: 'check', id: 'view.measure.scope', label: t('scope.title'), checked: showScope, onselect: () => { showScope = !showScope; scopeDirty = true; } },
            { kind: 'check', id: 'view.measure.spectrum', label: t('spectrum.title'), checked: showSpectrum, onselect: () => (showSpectrum = !showSpectrum) },
            { kind: 'check', id: 'view.measure.response', label: t('response.title'), checked: showResponse, onselect: () => (showResponse = !showResponse) },
          ],
        },
        { kind: 'separator' },
        { kind: 'check', id: 'view.sidebar', label: t('sidebar.title'), checked: sidebarOpen, onselect: () => (sidebarOpen = !sidebarOpen) },
      ],
    },
    {
      id: 'help',
      label: t('menu.help'),
      items: [
        { kind: 'action', id: 'help.open', label: t('help.open'), onselect: () => showHelp('about') },
        {
          kind: 'submenu',
          id: 'help.tutorials',
          label: t('help.tutorials'),
          items: HELP[locale].tutorials.map((topic) => ({
            kind: 'action' as const,
            id: `help.tutorial.${topic.id}`,
            label: topic.title,
            onselect: () => showHelp(topic.id),
          })),
        },
        { kind: 'action', id: 'help.shortcuts', label: t('help.shortcuts'), onselect: () => showHelp('shortcuts') },
        { kind: 'separator' },
        { kind: 'action', id: 'help.docs', label: t('help.docs'), onselect: () => window.open(DOCS_URL, '_blank', 'noreferrer') },
      ],
    },
  ]);
  try {
    sidebarOpen = window.localStorage.getItem('insoundbench.sidebar') !== 'closed';
  } catch {
    // No storage (private window, blocked): the panel is shown.
  }
  $effect(() => {
    try {
      window.localStorage.setItem('insoundbench.sidebar', sidebarOpen ? 'open' : 'closed');
    } catch {
      // Not saved: nothing else depends on it.
    }
    // The screens are drawn again when the space they have changes.
    scopeDirty = true;
  });

  let windowWidth = $state(0);
  $effect(() => {
    const canvas = spectrumCanvas;
    void windowWidth;
    void sidebarOpen;
    void showSpectrum;
    if (canvas !== null) drawSpectrumScreen(canvas, spectrumResult);
  });

  // Frequency response: a sweep of tones, one point at a time so the page can show the progress.
  let responseStart = $state(10);
  let responseEnd = $state(40000);
  let responseDensity = $state(12);
  let responseAmplitude = $state(0.01);
  let responseRunning = $state(false);
  let responseDone = $state(0);
  let responseTotal = $state(0);
  let responsePoints = $state<ResponsePoint[] | null>(null);
  let responseError = $state<Extract<MeasureResult, { ok: false }>['reason'] | null>(null);
  let responseFailed = $state(0);
  let responseCanvas = $state<HTMLCanvasElement | null>(null);
  const responseValid = $derived(
    responseStart >= 1 &&
      responseEnd <= RESPONSE_MAX_FREQUENCY &&
      responseEnd > responseStart &&
      responseDensity >= 1 &&
      responseDensity <= 30 &&
      responseAmplitude > 0,
  );
  const responseCorners = $derived(responsePoints === null ? null : findCorners(responsePoints));

  async function measureResponse() {
    if (responseRunning || !responseValid) return;
    responseRunning = true;
    responseError = null;
    responseFailed = 0;
    responsePoints = [];
    responseDone = 0;
    try {
      const circuit = simulated();
      const frequencies = logSweep(responseStart, responseEnd, responseDensity);
      responseTotal = frequencies.length;
      const points: ResponsePoint[] = [];
      for (const frequency of frequencies) {
        // Let the page draw the progress between two points.
        await new Promise((resolve) => setTimeout(resolve, 0));
        const measured = measureResponsePoint(circuit, frequency, responseAmplitude, oversampling);
        if (!measured.ok) {
          responseError = measured.reason;
          break;
        }
        points.push(measured.point);
        responseFailed += measured.failedSteps;
        responsePoints = [...points];
        responseDone = points.length;
      }
    } finally {
      responseRunning = false;
    }
  }

  function drawResponseScreen(canvas: HTMLCanvasElement, points: ResponsePoint[] | null) {
    const width = Math.round(canvas.clientWidth);
    const height = Math.round(canvas.clientHeight);
    const context = canvas.getContext('2d');
    if (width < 2 || height < 2 || context === null) return;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawResponse(context, width, height, points);
  }

  $effect(() => {
    const canvas = responseCanvas;
    void windowWidth;
    void sidebarOpen;
    void showResponse;
    if (canvas !== null) drawResponseScreen(canvas, responsePoints);
  });

  function calculateDc() {
    result = solveOperatingPoint(simulated());
  }

  function dcErrorText(failure: Extract<OperatingPoint, { ok: false }>): string {
    return t(`dc.error.${failure.reason}` as MessageKey, { message: failure.message });
  }

  function onLanguageChange(event: Event & { currentTarget: HTMLSelectElement }) {
    const value = event.currentTarget.value;
    if (isLocale(value)) {
      locale = value;
      storeLocale(value);
    }
  }

  // The part of the drawing that the canvas shows (zoom and pan).
  let viewport = $state<Viewport>(HOME);
  const shown = $derived(visibleRect(viewport));
  let spaceHeld = $state(false);
  let panning = $state<{ client: Point; from: Viewport } | null>(null);

  function zoomBy(factor: number, focus: Point = centre(viewport)) {
    viewport = zoomAt(viewport, factor, focus);
  }

  /** The rectangle that holds the whole drawing, or null if it is empty. */
  function drawingBounds(): Rect | null {
    const rects: Rect[] = [];
    for (const c of view.schematic.components) {
      const kind = coreKinds(c.type);
      if (kind) rects.push(componentBounds(kind, c));
    }
    for (const wire of view.schematic.wires) {
      const x = Math.min(wire.a.x, wire.b.x);
      const y = Math.min(wire.a.y, wire.b.y);
      rects.push({ x, y, width: Math.abs(wire.a.x - wire.b.x), height: Math.abs(wire.a.y - wire.b.y) });
    }
    for (const label of view.schematic.labels) {
      rects.push({ x: label.at.x - 12, y: label.at.y - 14, width: 24, height: 34 });
    }
    return union(rects);
  }

  function fitView() {
    viewport = fit(drawingBounds());
  }

  function onWheel(event: WheelEvent) {
    // Ctrl and the wheel zoom (a pinch on a trackpad is sent as Ctrl and the wheel too); the wheel
    // alone is left to scroll the page.
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoomBy(wheelFactor(event.deltaY), toPoint(event));
  }

  // A listener of its own, because the page makes the ones of `onwheel` passive.
  $effect(() => {
    const svg = svgElement;
    if (svg === null) return;
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  });

  function onPointerMove(event: PointerEvent) {
    if (panning !== null && svgElement) {
      const scale = shown.width / svgElement.clientWidth;
      viewport = panBy(
        panning.from,
        -(event.clientX - panning.client.x) * scale,
        -(event.clientY - panning.client.y) * scale,
      );
      return;
    }
    controller.pointerMove(toPoint(event));
  }

  function onPointerUp(event: PointerEvent) {
    if (panning !== null) {
      panning = null;
      return;
    }
    controller.pointerUp(toPoint(event));
  }

  function toPoint(event: MouseEvent): Point {
    const matrix = svgElement?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function onPointerDown(event: PointerEvent) {
    // The middle button, or the left one with Space held, moves the view.
    if (event.button === 1 || (event.button === 0 && spaceHeld)) {
      event.preventDefault();
      svgElement?.setPointerCapture(event.pointerId);
      panning = { client: { x: event.clientX, y: event.clientY }, from: viewport };
      return;
    }
    if (event.button !== 0) return;
    svgElement?.setPointerCapture(event.pointerId);
    controller.pointerDown(toPoint(event), event.shiftKey || event.ctrlKey || event.metaKey);
  }

  function onKeyDown(event: KeyboardEvent) {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('input, select, textarea')) return;
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key === '+' || event.key === '=') {
        zoomBy(ZOOM_STEP);
        event.preventDefault();
        return;
      }
      if (event.key === '-') {
        zoomBy(1 / ZOOM_STEP);
        event.preventDefault();
        return;
      }
      if (event.key === '0') {
        viewport = HOME;
        event.preventDefault();
        return;
      }
      if (event.key === ' ' && !(target instanceof HTMLElement && target.closest('button, a'))) {
        spaceHeld = true;
        event.preventDefault();
        return;
      }
    }
    if (controller.key(event)) event.preventDefault();
  }

  function onKeyUp(event: KeyboardEvent) {
    if (event.key === ' ') spaceHeld = false;
  }

  function symbolTransform(
    placed: { x: number; y: number; rotation: number; mirrored: boolean },
    width: number,
    height: number,
  ): string {
    const flip = placed.mirrored ? -1 : 1;
    return (
      `translate(${placed.x + width / 2} ${placed.y + height / 2}) rotate(${placed.rotation}) ` +
      `scale(${flip} 1) translate(${-width / 2} ${-height / 2})`
    );
  }

  const isSelected = (kind: string, id: string) => state.selected.has(`${kind}:${id}`);
  // While a part is dragged the drawing is the one the move would make, with its wires stretched.
  const drawn = $derived.by(() => {
    void revision;
    const d = state.drag;
    return d === null
      ? view.schematic
      : moveWithWires(view.schematic, coreKinds, controller.selected, d.dx, d.dy);
  });

  // Where the name and the value of each component are written: free places, unless moved by hand.
  const textSpots = $derived.by(() =>
    layoutLabels(drawn, coreKinds, (c) =>
      summary(pluginByType.get(c.type)?.params ?? [], c.params),
    ),
  );

  function grabText(event: PointerEvent, id: string, which: 'name' | 'value', spot: Point) {
    if (event.button !== 0 || spaceHeld) return;
    event.stopPropagation();
    svgElement?.setPointerCapture(event.pointerId);
    controller.startTextDrag(id, which, toPoint(event), spot);
  }

  const selected = $derived.by(() => {
    const selection = state.selection;
    if (state.count !== 1 || selection?.kind !== 'component') return null;
    return view.schematic.components.find((c) => c.id === selection.id) ?? null;
  });
  // What the properties panel shows for the selected part: a plugin, or the exposed parameters of a
  // subcircuit.
  const selectedPlugin = $derived.by(() => {
    if (!selected) return null;
    const plugin = pluginByType.get(selected.type);
    if (plugin !== undefined) return plugin;
    const sub = definitionOf(selected.type);
    return sub === undefined
      ? null
      : { id: selected.type, label: sub.name, params: instanceParams(sub, paramsOf) };
  });

  let renameError = $state<MessageKey | null>(null);
  $effect(() => {
    void selected?.id;
    renameError = null;
  });

  /** Applies the name typed for the selected component; puts the old one back if it is not valid. */
  function onRename(event: Event & { currentTarget: HTMLInputElement }) {
    const id = selected?.id;
    if (id === undefined) return;
    const name = event.currentTarget.value.trim();
    const result = controller.renameComponent(id, name);
    if (result === 'ok') {
      panelSettings = renameSetting(panelSettings, id, name);
      editFrame((edit) => ({
        ...edit,
        params: edit.params.map((p) => (p.component === id ? { ...p, component: name } : p)),
      }));
      if (extras.panel !== undefined) extras = { ...extras, panel: renamePanelTarget(extras.panel, id, name) };
      renameError = null;
    } else {
      renameError = result === 'duplicate' ? 'rename.duplicate' : 'rename.invalid';
      event.currentTarget.value = id;
    }
  }

  /** Applies the text typed for a numeric parameter; puts the old value back if it is not valid. */
  function onValueChange(
    event: Event & { currentTarget: HTMLInputElement },
    id: string,
    def: ParamDefinition,
    current: number,
  ) {
    const result = parseParam(def, event.currentTarget.value);
    if (result.ok) {
      controller.setParam(id, def.id, result.value);
      event.currentTarget.value = formatParam(def, result.value);
    } else {
      event.currentTarget.value = formatParam(def, current);
    }
  }

  /** Moves a parameter to the next or previous value of its series of preferred values. */
  function stepValue(id: string, def: ParamDefinition, current: number, direction: 1 | -1) {
    if (def.series === undefined) return;
    const next = stepInSeries(current, direction, def.series);
    const result = parseParam(def, String(next));
    if (result.ok) controller.setParam(id, def.id, result.value);
  }
</script>

<svelte:window
  onkeydown={onKeyDown}
  onkeyup={onKeyUp}
  onblur={() => (spaceHeld = false)}
  bind:innerWidth={windowWidth}
  onresize={() => (scopeDirty = true)}
/>

<main>
  <header>
    <div class="title">
      <Logo size={36} />
      <h1 class="wordmark" aria-label={t('app.title')}>
        <span class="in">IN</span><span class="sound">sound</span><span class="bench">Bench</span>
      </h1>
      <span class="status">{t('app.status')}</span>
    </div>
    <div class="header-controls">
      <input
        bind:this={themeInput}
        type="file"
        accept=".json,application/json"
        hidden
        onchange={onThemeFileChosen}
      />
      <label>
        <span>{t('language.label')}</span>
        <select onchange={onLanguageChange}>
          {#each LOCALES as code (code)}
            <option value={code} selected={code === locale}>{languageNames[code]}</option>
          {/each}
        </select>
      </label>
    </div>
  </header>

  <MenuBar {menus} label={t('menu.label')} />

  {#if audioMessage}
    <p class="file-message {audioMessage.kind}" role="status">{audioMessage.text}</p>
  {:else if playing}
    <p class="file-message" role="status">
      {t('audio.playing')}
      {#if failedSteps > 0}{t('audio.failed', {
          failed: String(failedSteps),
          total: String(totalSteps),
        })}{/if}
    </p>
  {/if}
  {#if fileMessage}
    <p class="file-message {fileMessage.kind}" role="status">{fileMessage.text}</p>
  {/if}

  <div class="toolbar">
    <button
      type="button"
      class="sidebar-toggle"
      aria-pressed={sidebarOpen}
      aria-controls="sidebar"
      title={sidebarOpen ? t('sidebar.hide') : t('sidebar.show')}
      onclick={() => (sidebarOpen = !sidebarOpen)}>{t('sidebar.title')}</button
    >
    <span class="separator"></span>
    <input
      bind:this={spiceInput}
      type="file"
      accept=".cir,.net,.sp,.spi,.spice,.lib,.sub,.txt,text/plain"
      hidden
      onchange={onSpiceChosen}
    />
    <input
      bind:this={fileInput}
      type="file"
      accept=".json,application/json"
      hidden
      onchange={onFileChosen}
    />
    <input
      type="text"
      aria-label={t('file.name')}
      placeholder={t('file.name')}
      size="16"
      bind:value={circuitName}
    />
    <span class="separator"></span>
    <button
      type="button"
      aria-pressed={state.tool.kind === 'select'}
      onclick={() => controller.setTool({ kind: 'select' })}
      title={t('tool.select')}
      aria-label={t('tool.select')}
    ><Icon name="select" /></button
    >
    <button
      type="button"
      aria-pressed={state.tool.kind === 'wire'}
      onclick={() => controller.setTool({ kind: 'wire' })}
      title={t('tool.wire')}
      aria-label={t('tool.wire')}
    ><Icon name="wire" /></button
    >
    <button
      type="button"
      aria-pressed={state.tool.kind === 'label' && state.tool.name === 'gnd'}
      onclick={() => controller.setTool({ kind: 'label', name: 'gnd' })}
      title={t('tool.ground')}
      aria-label={t('tool.ground')}
    ><Icon name="ground" /></button
    >
    <span class="group">
      <input
        type="text"
        aria-label={t('tool.labelName')}
        placeholder={t('tool.labelName')}
        size="8"
        bind:value={labelName}
      />
      <button
        type="button"
        disabled={!isValidNetName(labelName)}
        aria-pressed={state.tool.kind === 'label' && state.tool.name === labelName}
        onclick={() => controller.setTool({ kind: 'label', name: labelName })}
      title={t('tool.label')}
      aria-label={t('tool.label')}
    ><Icon name="label" /></button
    >
    </span>
    <span class="separator"></span>
    <button type="button" disabled={state.count === 0} onclick={() => controller.rotateSelection()}
      title={t('action.rotate')}
      aria-label={t('action.rotate')}
    ><Icon name="rotate" /></button
    >
    <button type="button" disabled={state.count === 0} onclick={() => controller.mirrorSelection()}
      title={t('action.mirror')}
      aria-label={t('action.mirror')}
    ><Icon name="mirror" /></button
    >
    <button
      type="button"
      disabled={!state.selectedComponents}
      onclick={onMakeSubcircuit}
      title={t('action.makeSubcircuit')}
      aria-label={t('action.makeSubcircuit')}
    ><Icon name="subcircuit" /></button
    >
    <button
      type="button"
      disabled={!selected || definitionOf(selected.type) === undefined}
      onclick={openSubcircuit}
      title={t('action.openSubcircuit')}
      aria-label={t('action.openSubcircuit')}
    ><Icon name="enter" /></button
    >
    <button type="button" disabled={state.count === 0} onclick={() => controller.deleteSelection()}
      title={t('action.delete')}
      aria-label={t('action.delete')}
    ><Icon name="delete" /></button
    >
    <span class="separator"></span>
    <button type="button" disabled={!state.canUndo} onclick={() => editor.undo()}
      title={t('action.undo')}
      aria-label={t('action.undo')}
    ><Icon name="undo" /></button
    >
    <button type="button" disabled={!state.canRedo} onclick={() => editor.redo()}
      title={t('action.redo')}
      aria-label={t('action.redo')}
    ><Icon name="redo" /></button
    >
    <span class="separator"></span>
    {#if playing}
      <button type="button" onclick={() => stopSound()}>{t('audio.stop')}</button>
    {:else}
      <button
        type="button"
        title={t('audio.hint')}
        disabled={hasErrors || starting}
        onclick={play}
        >{starting ? t('audio.starting') : t('audio.play')}</button
      >
    {/if}
  </div>

  <div class="shell">
    {#if sidebarOpen}
      <aside class="sidebar" id="sidebar" aria-label={t('sidebar.title')}>
      <section class="issues" aria-live="polite">
        <h2>{t('issues.title')}</h2>
        {#if view.issues.length === 0}
          <p>{t('issues.none')}</p>
        {:else}
          <ul>
            {#each view.issues as issue, index (index)}
              <li class={issue.severity}>{issueText(locale, issue)}</li>
            {/each}
          </ul>
        {/if}
      </section>

      <PedalboardPanel
        {locale}
        {examples}
        bind:board
        paramsOf={boardParams}
        onopen={enterBoard}
        onedit={onBoardEdit}
      />

      <section class="dc" aria-live="polite">
        <h2>{t('dc.title')}</h2>
        <button type="button" disabled={hasErrors} onclick={calculateDc}>{t('dc.button')}</button>
        {#if hasErrors}
          <p>{t('dc.blocked')}</p>
        {/if}
        {#if result}
          {#if result.ok}
            <h3>{t('dc.voltages')}</h3>
            <ul>
              {#each result.voltages as v (v.net)}
                <li>{v.net}: {formatSi(v.volts, 'V')}</li>
              {/each}
            </ul>
            {#if result.currents.length > 0}
              <h3>{t('dc.currents')}</h3>
              <ul>
                {#each result.currents as c (c.component)}
                  <li>{c.component}: {formatSi(c.amps, 'A')}</li>
                {/each}
              </ul>
            {/if}
            <p class="note">{t('dc.note')}</p>
          {:else}
            <p class="error">{dcErrorText(result)}</p>
          {/if}
        {/if}
      </section>


      <section class="audio">
        <h2>{t('audio.title')}</h2>
        <label class="inline">
          <span>{t('audio.oversampling')}</span>
          <select
            disabled={playing || starting}
            onchange={(event) => (oversampling = Number(event.currentTarget.value) as Oversampling)}
          >
            {#each [1, 2, 4] as factor (factor)}
              <option value={factor} selected={factor === oversampling}>{factor}x</option>
            {/each}
          </select>
        </label>
        <label class="inline">
          <span>{t('audio.volume')}</span>
          <input type="range" min="0" max="1" step="0.01" bind:value={volume} />
        </label>
        {#if view.ports.input !== null}
          <label class="inline">
            <span>{t('audio.inputDevice')}</span>
            <select disabled={playing || starting} bind:value={inputDevice}>
              <option value="">{t('audio.defaultDevice')}</option>
              <option value={VIRTUAL_GUITAR}>{t('audio.guitar')}</option>
              <option value={GUITAR_SAMPLE}>{t('audio.sample')}</option>
              <option value={AUDIO_FILE}>{t('audio.file')}</option>
              <option value={TEST_TONE}>{t('audio.testTone')}</option>
              <option value={WHITE_NOISE}>{t('audio.whiteNoise')}</option>
              {#each inputs as device, index (device.id)}
                <option value={device.id}>{deviceName(device, index)}</option>
              {/each}
            </select>
          </label>
          <label class="inline">
            <span>{t('audio.inputGain')}</span>
            <input type="range" min="0" max="4" step="0.05" bind:value={inputGain} />
            <output>{inputGain.toFixed(2)} V</output>
          </label>
          {#if inputDevice === GUITAR_SAMPLE}
            <label class="inline">
              <span>{t('audio.sampleNumber')}</span>
              <select disabled={playing || starting} bind:value={sampleNumber}>
                {#each Array.from({ length: SAMPLE_COUNT }, (_, k) => k + 1) as n (n)}
                  <option value={n}>{n}</option>
                {/each}
              </select>
            </label>
            <p class="note">
              {t('audio.sampleCredit')}
              <a href={SAMPLE_REPOSITORY} target="_blank" rel="noreferrer">DryGuitarSamples</a>,
              <a href={SAMPLE_LICENSE} target="_blank" rel="noreferrer">CC BY 4.0</a>.
            </p>
          {:else if inputDevice === AUDIO_FILE}
            <label class="inline">
              <span>{t('audio.chooseFile')}</span>
              <input
                type="file"
                accept="audio/*"
                disabled={playing || starting}
                onchange={(event) => (audioFile = event.currentTarget.files?.[0] ?? null)}
              />
            </label>
          {:else if inputDevice === VIRTUAL_GUITAR}
            <div class="guitar">
              <GuitarStrings
                names={STRINGS}
                enabled={playing}
                onpluck={pluck}
                plucks={pluckCounts}
                {fret}
                onfret={(n) => (fret = n)}
                fretLabel={t('audio.fretLabel')}
                label={t('audio.guitar')}
              />
              <p class="note">{t('audio.pluckHint')}</p>
              <button
                type="button"
                class="strum"
                class:strummed={strumming}
                disabled={!playing}
                onclick={strum}>{t('audio.strum')}</button
              >
            </div>
          {:else if inputDevice !== TEST_TONE &&
            inputDevice !== WHITE_NOISE}
            <p class="note">{t('audio.feedback')}</p>
          {/if}
        {/if}
        {#if chooseOutput}
          <label class="inline">
            <span>{t('audio.outputDevice')}</span>
            <select disabled={playing || starting} bind:value={outputDevice}>
              <option value="">{t('audio.defaultDevice')}</option>
              {#each outputs as device, index (device.id)}
                <option value={device.id}>{deviceName(device, index)}</option>
              {/each}
            </select>
          </label>
        {/if}
      </section>

      </aside>
    {/if}

    {#if isBoard}
      <input
        bind:this={pedalFileInput}
        type="file"
        accept=".json,application/json"
        hidden
        onchange={onPedalFileChosen}
      />
      <div class="workspace">
        <PedalboardView
          {board}
          controls={view.controls}
          levels={playing ? ledLevels : {}}
          {skin}
          onchange={(component, param, value) => controller.setLiveParam(component, param, value)}
          onmove={moveBoardPedal}
          onremove={removeBoardPedal}
          onedit={editBoardPedal}
          onupdate={askPedalFile}
          onplace={placeBoardNode}
          onplaces={placeBoardNodes}
          onconnect={connectBoardJacks}
          ondisconnect={disconnectBoardJacks}
          onchain={chainBoardPedals}
          onarrange={arrangeBoard}
          guitarSummary={guitarSummary(board)}
          labels={{
            guitar: t('board.view.guitar'),
            output: t('board.view.output'),
            empty: t('board.view.empty'),
            noControls: t('board.view.noControls'),
            up: (id) => t('board.view.up', { name: id }),
            down: (id) => t('board.view.down', { name: id }),
            remove: (id) => t('board.remove', { name: id }),
            edit: (id) => t('board.view.edit', { name: id }),
            update: (id) => t('board.view.update', { name: id }),
            chain: t('board.view.chain'),
            arrange: t('board.view.arrange'),
            hint: t('board.view.hint'),
            removeCable: t('board.view.removeCable'),
            silent: t('board.view.silent'),
            jackOut: (name) => t('board.view.jackOut', { name }),
            jackIn: (name) => t('board.view.jackIn', { name }),
            panel: {
              title: t('panel.title'),
              on: t('panel.on'),
              off: t('panel.off'),
              press: t('panel.press'),
            },
          }}
        />
      </div>
    {:else}
    <div class="workspace">
    <nav class="palette" aria-label={t('palette.title')}>
      <h2>{t('palette.title')}</h2>
      <div class="palette-grid">
        {#each corePlugins as plugin (plugin.id)}
          {@const name = componentTip(locale, plugin.id, plugin.label)}
          <button
            type="button"
            class="part"
            title={name}
            aria-label={name}
            aria-pressed={state.tool.kind === 'place' && state.tool.type === plugin.id}
            onclick={() => controller.setTool({ kind: 'place', type: plugin.id })}
          >
            <svg
              viewBox="-6 -6 {plugin.symbol.width + 12} {plugin.symbol.height + 12}"
              aria-hidden="true"
            >
              {@html symbolMarkup(plugin, {})}
            </svg>
          </button>
        {/each}
      </div>
      {#if Object.keys(subcircuits).length > 0}
        <h3 class="palette-title">{t('subcircuit.palette')}</h3>
        <div class="palette-grid">
          {#each Object.entries(subcircuits) as [id, def] (id)}
            {@const type = `sub:${id}`}
            {@const box = coreKinds(type)}
            {#if box}
              <button
                type="button"
                class="part"
                title={def.name}
                aria-label={def.name}
                aria-pressed={state.tool.kind === 'place' && state.tool.type === type}
                onclick={() => controller.setTool({ kind: 'place', type })}
              >
                <svg viewBox="-6 -6 {box.width + 12} {box.height + 12}" aria-hidden="true">
                  {@html subcircuitSymbol(def)}
                </svg>
              </button>
            {/if}
          {/each}
        </div>
      {/if}
    </nav>

    <div class="canvas-column">
      {#if editingPart !== null}
        <div class="editing-sub" role="status">
          <span>{t('part.editing', { name: editingPart })}</span>
          <button
            type="button"
            onclick={() => {
              const problem = enterBoard();
              if (problem !== null) fileMessage = { kind: 'error', text: problem };
            }}>{t('part.apply')}</button
          >
          <button type="button" onclick={discardPart}>{t('part.discard')}</button>
        </div>
      {/if}
      {#if frame}
        <div class="editing-sub" role="status">
          <span>{t('subcircuit.editing', { name: frame.edit.name })}</span>
          <button type="button" onclick={closeSubcircuit}>{t('subcircuit.back')}</button>
        </div>
      {/if}
      <details class="shortcuts">
        <summary>{t('shortcuts.title')}</summary>
        <p class="hint">{t(`hint.${state.tool.kind}` as MessageKey)}</p>
        <p class="hint">{t('hint.shortcuts')}</p>
      </details>
      <div class="zoom" role="group" aria-label={t('zoom.label')}>
        <button type="button" title={t('zoom.out')} aria-label={t('zoom.out')} onclick={() => zoomBy(1 / ZOOM_STEP)}
          >−</button
        >
        <span class="zoom-value" aria-live="polite">{zoomPercent(viewport)}</span>
        <button type="button" title={t('zoom.in')} aria-label={t('zoom.in')} onclick={() => zoomBy(ZOOM_STEP)}
          >+</button
        >
        <button type="button" title={t('zoom.reset')} onclick={() => (viewport = HOME)}
          >{t('zoom.reset')}</button
        >
        <button type="button" title={t('zoom.fit')} onclick={fitView}>{t('zoom.fit')}</button>
      </div>
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <svg
        bind:this={svgElement}
        class="canvas"
        class:pan={spaceHeld}
        class:panning={panning !== null}
        viewBox={viewBox(viewport)}
        role="application"
        aria-label={t('canvas.label')}
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointerleave={() => controller.pointerLeave()}
        onauxclick={(event) => event.preventDefault()}
        ondblclick={() => controller.doubleClick()}
      >
        <defs>
          <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <circle cx="0" cy="0" r={Math.max(0.8, 0.6 / viewport.zoom)} class="grid-dot" />
          </pattern>
        </defs>
        <rect x={shown.x} y={shown.y} width={shown.width} height={shown.height} class="paper" />
        <rect
          x={shown.x}
          y={shown.y}
          width={shown.width}
          height={shown.height}
          fill="url(#grid)"
        />

        {#each drawn.wires as wire (wire.id)}
          <line
            x1={wire.a.x}
            y1={wire.a.y}
            x2={wire.b.x}
            y2={wire.b.y}
            class="wire"
            class:selected={isSelected('wire', wire.id)}
          />
        {/each}

        {#each drawn.components as c (c.id)}
          {@const kind = coreKinds(c.type)}
          {#if kind}
            {@const params = pluginByType.get(c.type)?.params ?? []}
            {@const pos = c}
            {@const bounds = componentBounds(kind, pos)}
            <g class="component" class:selected={isSelected('component', c.id)}>
              <g transform={symbolTransform(pos, kind.width, kind.height)}>
                {@html symbolOf(c.type, c.params)}
              </g>
              {#each ['name', 'value'] as const as which (which)}
                {@const spot = textSpots.get(c.id)?.[which]}
                {#if spot}
                  {@const dragging =
                    state.textDrag?.id === c.id && state.textDrag.which === which
                      ? state.textDrag
                      : null}
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <text
                    x={dragging?.x ?? spot.x}
                    y={dragging?.y ?? spot.y}
                    text-anchor="middle"
                    dominant-baseline="central"
                    class="name movable"
                    class:value={which === 'value'}
                    class:moving={dragging !== null}
                    onpointerdown={(event) => grabText(event, c.id, which, spot)}
                    ondblclick={(event) => {
                      event.stopPropagation();
                      controller.resetText(c.id, which);
                    }}>{spot.text}</text
                  >
                {/if}
              {/each}
              {#each kind.pins as pin (pin.id)}
                {@const at = pinPosition(kind, pos, pin.id)}
                <circle
                  cx={at.x}
                  cy={at.y}
                  r="3"
                  class="pin"
                  class:unconnected={view.unconnected.has(`${c.id}.${pin.id}`)}
                />
              {/each}
              {#if isSelected('component', c.id)}
                <rect
                  x={bounds.x - 4}
                  y={bounds.y - 4}
                  width={bounds.width + 8}
                  height={bounds.height + 8}
                  class="selection-box"
                />
              {/if}
            </g>
          {/if}
        {/each}

        {#if state.drag === null}
          {#each view.junctions as at (`${at.x},${at.y}`)}
            <circle cx={at.x} cy={at.y} r="3.5" class="junction" />
          {/each}
        {/if}

        {#each drawn.labels as label (label.id)}
          <g
            transform="translate({label.at.x} {label.at.y})"
            class="label"
            class:selected={isSelected('label', label.id)}
          >
            {#if label.name === 'gnd'}
              <path d="M0 0V8M-9 8H9M-6 12H6M-3 16H3" class="ground" />
            {:else}
              <circle r="3" class="label-dot" />
              <text x="6" y="-6" class="name">{label.name}</text>
            {/if}
          </g>
        {/each}

        {#if state.band}
          <rect
            x={state.band.x}
            y={state.band.y}
            width={state.band.width}
            height={state.band.height}
            class="band"
            class:crossing={state.band.crossing}
          />
        {/if}

        {#if state.tool.kind === 'place' && state.cursor}
          {@const ghostKind = coreKinds(state.tool.type)}
          {#if ghostKind}
            <g
              class="ghost"
              transform={symbolTransform(
                { x: state.cursor.x, y: state.cursor.y, rotation: 0, mirrored: false },
                ghostKind.width,
                ghostKind.height,
              )}
            >
              {@html symbolOf(state.tool.type, {})}
            </g>
          {/if}
        {/if}

        {#if state.wireStart && state.cursor}
          <polyline
            class="wire preview"
            fill="none"
            points="{state.wireStart.x},{state.wireStart.y} {state.cursor.x},{state.wireStart.y} {state.cursor
              .x},{state.cursor.y}"
          />
        {/if}
        {#if state.cursor && (state.tool.kind === 'wire' || state.tool.kind === 'label')}
          <circle cx={state.cursor.x} cy={state.cursor.y} r="4" class="cursor" />
        {/if}
      </svg>
    </div>

    <aside class="properties" aria-label={t('properties.title')}>
      <h2>{t('properties.title')}</h2>
      {#if frame}
        <section class="sub-edit">
          <label class="inline">
            <span>{t('subcircuit.name')}</span>
            <input
              type="text"
              value={frame.edit.name}
              maxlength="40"
              onchange={(event) =>
                editFrame((edit) => ({
                  ...edit,
                  name: event.currentTarget.value.trim() || edit.name,
                }))}
            />
          </label>
          <h3>{t('subcircuit.ports')}</h3>
          {#if frame.edit.ports.length === 0}
            <p class="note">{t('subcircuit.noPorts')}</p>
          {/if}
          <ul class="ports">
            {#each frame.edit.ports as port (port.id)}
              <li>
                <span>{port.id}</span>
                <button
                  type="button"
                  title={t('subcircuit.removePort', { name: port.id })}
                  aria-label={t('subcircuit.removePort', { name: port.id })}
                  onclick={() =>
                    editFrame((edit) => ({
                      ...edit,
                      ports: edit.ports.filter((p) => p.id !== port.id),
                    }))}>×</button
                >
              </li>
            {/each}
          </ul>
          {#if candidates.length > 0}
            <select
              aria-label={t('subcircuit.addPort')}
              onchange={(event) => {
                const net = event.currentTarget.value;
                event.currentTarget.value = '';
                if (net !== '') {
                  editFrame((edit) => ({ ...edit, ports: [...edit.ports, { id: net, net }] }));
                }
              }}
            >
              <option value="">{t('subcircuit.addPort')}</option>
              {#each candidates as net (net)}
                <option value={net}>{net}</option>
              {/each}
            </select>
          {/if}
        </section>
      {/if}
      {#if selected && selectedPlugin}
        <p class="component-title">
          {selected.id} · {componentName(locale, selectedPlugin.id, selectedPlugin.label)}
        </p>
        <label class="inline">
          <span>{t('rename.label')}</span>
          <input
            type="text"
            value={selected.id}
            maxlength="24"
            spellcheck="false"
            autocomplete="off"
            onchange={onRename}
          />
        </label>
        {#if renameError}
          <p class="note" role="alert">{t(renameError)}</p>
        {/if}
        <div class="param">
          <label class="inline">
            <input
              type="checkbox"
              checked={selected.nameLabel?.hidden !== true}
              onchange={(event) =>
                controller.setTextVisible(selected.id, 'name', event.currentTarget.checked)}
            />
            <span>{t('labels.showName')}</span>
          </label>
          <label class="inline">
            <input
              type="checkbox"
              checked={selected.valueLabel?.hidden !== true}
              onchange={(event) =>
                controller.setTextVisible(selected.id, 'value', event.currentTarget.checked)}
            />
            <span>{t('labels.showValue')}</span>
          </label>
          <p class="note">{t('labels.hint')}</p>
        </div>
        {#each selectedPlugin.params.filter((p) => p.hidden !== true) as def (def.id)}
          {@const value = paramValue(def, selected.params)}
          {@const control = controlFor(def)}
          {@const label = paramLabel(locale, def.id, def.label)}
          {@const owner = selected.id}
          <div class="param">
            {#if control === 'toggle'}
              <label class="inline">
                <input
                  type="checkbox"
                  checked={value === true}
                  onchange={(event) => controller.setParam(owner, def.id, event.currentTarget.checked)}
                />
                <span>{label}</span>
              </label>
            {:else if control === 'choice'}
              <label class="stacked">
                <span>{label}</span>
                <select
                  onchange={(event) => controller.setParam(owner, def.id, event.currentTarget.value)}
                >
                  {#each def.choices ?? [] as choice (choice)}
                    <option value={choice} selected={choice === value}
                      >{choiceLabel(locale, choice)}</option
                    >
                  {/each}
                </select>
              </label>
            {:else if control === 'slider'}
              <label class="stacked">
                <span>{label}: {Math.round(Number(value) * 100)} %</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={Number(value)}
                  onchange={(event) =>
                    controller.setParam(owner, def.id, Number(event.currentTarget.value))}
                />
              </label>
            {:else if typeof value === 'number'}
              <label class="stacked">
                <span>{label}</span>
                <span class="param-row">
                  <input
                    type="text"
                    inputmode="decimal"
                    size="10"
                    value={formatParam(def, value)}
                    onchange={(event) => onValueChange(event, owner, def, value)}
                  />
                  {#if def.series}
                    <button
                      type="button"
                      title={t('properties.stepDown')}
                      aria-label={t('properties.stepDown')}
                      onclick={() => stepValue(owner, def, value, -1)}>−</button
                    >
                    <button
                      type="button"
                      title={t('properties.stepUp')}
                      aria-label={t('properties.stepUp')}
                      onclick={() => stepValue(owner, def, value, 1)}>+</button
                    >
                  {/if}
                </span>
              </label>
            {/if}
            {#if frame && pluginByType.has(selected.type)}
              <label class="inline expose">
                <input
                  type="checkbox"
                  checked={isExposed(owner, def.id)}
                  onchange={(event) => onExpose(owner, def.id, label, event.currentTarget.checked)}
                />
                <span>{t('subcircuit.expose')}</span>
              </label>
            {/if}
          </div>
        {/each}
      {:else}
        <p class="hint">{t('properties.none')}</p>
      {/if}

      {#if view.controls.length > 0 && !frame}
        <section class="panel">
          <h2>{t('panel.title')}</h2>
          <Panel
            controls={panelView}
            editing={editingPanel}
            skin={skinFor(skin, sanitizeAppearance(extras.appearance))}
            moveLabel={(name) => t('panel.move', { name })}
            onmove={(component, position) =>
              (panelSettings = setPosition(panelSettings, component, position))}
            levels={playing ? ledLevels : {}}
            onchange={(component, param, value) => controller.setLiveParam(component, param, value)}
            labels={{
              title: t('panel.title'),
              on: t('panel.on'),
              off: t('panel.off'),
              press: t('panel.press'),
            }}
          />
          <label class="skin">
            <span>{t('panel.skin')}</span>
            <select
              value={skinId}
              onchange={(event) => {
                skinId = event.currentTarget.value;
                storeSkin(skinId);
              }}
            >
              {#each SKINS as option (option.id)}
                <option value={option.id}>{t(`panel.skin.${option.id}` as MessageKey)}</option>
              {/each}
            </select>
          </label>
          <AppearanceEditor
            {locale}
            appearance={sanitizeAppearance(extras.appearance)}
            {circuitName}
            onchange={(next) => {
              const updated = { ...extras };
              delete updated.appearance;
              extras = next === undefined ? updated : { ...updated, appearance: next };
            }}
          />
          <button
            type="button"
            class="panel-edit"
            aria-pressed={editingPanel}
            onclick={() => (editingPanel = !editingPanel)}
          >
            {editingPanel ? t('panel.done') : t('panel.edit')}
          </button>
          {#if editingPanel}
            <p class="note">{t('panel.editHint')}</p>
            <ul class="panel-labels">
              {#each view.controls as control (controlKey(control))}
                <li>
                  <label>
                    <span>{control.name ?? control.component}</span>
                    <input
                      type="text"
                      maxlength="24"
                      placeholder={control.name ?? control.component}
                      value={panelSettings[controlKey(control)]?.label ?? ''}
                      oninput={(event) =>
                        (panelSettings = setLabel(
                          panelSettings,
                          controlKey(control),
                          event.currentTarget.value,
                        ))}
                    />
                  </label>
                  {#if control.kind === 'knob'}
                    <select
                      aria-label={t('panel.display', { name: control.name ?? control.component })}
                      value={panelSettings[controlKey(control)]?.display ?? 'knob'}
                      onchange={(event) =>
                        (panelSettings = setDisplay(
                          panelSettings,
                          controlKey(control),
                          event.currentTarget.value === 'treadle' ? 'treadle' : undefined,
                        ))}
                    >
                      <option value="knob">{t('panel.display.knob')}</option>
                      <option value="treadle">{t('panel.display.treadle')}</option>
                    </select>
                  {/if}
                </li>
              {/each}
            </ul>
            <button type="button" onclick={() => (panelSettings = resetPositions(panelSettings))}>
              {t('panel.resetPositions')}
            </button>
          {/if}
        </section>
      {/if}
    </aside>
    </div>
    {/if}
  </div>

  <div class="instruments">
      <section class="scope" hidden={!showScope}>
        <h2>{t('scope.title')}</h2>
        <p class="note">{t('scope.hint')}</p>
        <div class="scope-nets" role="group" aria-label={t('scope.nets')}>
          {#each view.nets as net (net)}
            {@const index = activeNets.indexOf(net)}
            <label class="inline">
              <input
                type="checkbox"
                checked={index >= 0}
                disabled={index < 0 && activeNets.length >= MAX_PROBES}
                onchange={() => toggleNet(net)}
              />
              {#if index >= 0}
                <span class="swatch" style:background={TRACE_COLORS[index % TRACE_COLORS.length]}
                ></span>
              {/if}
              <span>{net}</span>
            </label>
          {:else}
            <span class="note">{t('scope.noNets')}</span>
          {/each}
        </div>
        <div class="scope-buttons">
          <button type="button" disabled={selectedWireNet === null} onclick={addSelectedWire}
            >{t('scope.addSelected')}</button
          >
          <button
            type="button"
            disabled={scopeNets.length === 0}
            onclick={() => {
              scopeNote = null;
              scopeNets = [];
            }}>{t('scope.clear')}</button
          >
          <button
            type="button"
            aria-pressed={scopeMode === 'frozen'}
            disabled={!playing || activeNets.length === 0}
            onclick={toggleFreeze}
            >{scopeMode === 'frozen' ? t('scope.run') : t('scope.freeze')}</button
          >
          <button
            type="button"
            aria-pressed={scopeMode === 'single'}
            disabled={!playing || activeNets.length === 0 || triggerEdge === 'off'}
            title={triggerEdge === 'off' ? t('scope.singleNeedsTrigger') : t('scope.singleHint')}
            onclick={armSingle}>{t('scope.single')}</button
          >
        </div>
        {#if scopeNote}
          <p class="note" role="status">{t(scopeNote)}</p>
        {/if}
        <canvas bind:this={scopeCanvas} class="screen" role="img" aria-label={t('scope.screen')}
        ></canvas>
        {#if !playing}
          <p class="note">{t('scope.waiting')}</p>
        {:else if activeNets.length === 0}
          <p class="note">{t('scope.pickNet')}</p>
        {:else if scopeMode === 'single'}
          <p class="note" role="status">{t('scope.armed')}</p>
        {:else if scopeMode === 'frozen'}
          <p class="note" role="status">{t('scope.frozen')}</p>
        {:else if !scopeTriggered && triggerEdge !== 'off'}
          <p class="note">{t('scope.untriggered')}</p>
        {/if}
        <div class="scope-controls">
          <label class="inline">
            <span>{t('scope.timePerDiv')}</span>
            <select bind:value={timePerDiv}>
              {#each TIME_PER_DIV as step (step)}
                <option value={step}>{formatSi(step, 's')}</option>
              {/each}
            </select>
          </label>
          <label class="inline">
            <span>{t('scope.voltsPerDiv')}</span>
            <select bind:value={voltsPerDiv}>
              <option value="auto">{t('scope.auto')} ({formatSi(scopeVolts, 'V')})</option>
              {#each VOLTS_PER_DIV as step (step)}
                <option value={step}>{formatSi(step, 'V')}</option>
              {/each}
            </select>
          </label>
          <label class="inline">
            <span>{t('scope.coupling')}</span>
            <select bind:value={coupling}>
              <option value="dc">{t('scope.dc')}</option>
              <option value="ac">{t('scope.ac')}</option>
            </select>
          </label>
          <label class="inline">
            <span>{t('scope.trigger')}</span>
            <select bind:value={triggerEdge}>
              <option value="off">{t('scope.triggerOff')}</option>
              <option value="rising">{t('scope.triggerRising')}</option>
              <option value="falling">{t('scope.triggerFalling')}</option>
            </select>
          </label>
          <label class="inline">
            <span>{t('scope.level')}</span>
            <input type="number" step="0.01" size="6" bind:value={triggerLevel} />
          </label>
        </div>
        {#if scopeReadout.length > 0}
          <table class="readout">
            <thead>
              <tr>
                <th>{t('scope.net')}</th>
                <th>{t('scope.peakToPeak')}</th>
                <th>{t('scope.mean')}</th>
                <th>{t('scope.rms')}</th>
              </tr>
            </thead>
            <tbody>
              {#each scopeReadout as row, index (row.net)}
                <tr>
                  <td
                    ><span
                      class="swatch"
                      style:background={TRACE_COLORS[index % TRACE_COLORS.length]}
                    ></span>
                    {row.net}</td
                  >
                  <td>{formatSi(row.peakToPeak, 'V')}</td>
                  <td>{formatSi(row.mean, 'V')}</td>
                  <td>{formatSi(row.rms, 'V')}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </section>

      <section class="scope spectrum" hidden={!showSpectrum}>
        <h2>{t('spectrum.title')}</h2>
        <p class="note">{t('spectrum.hint')}</p>
        <div class="scope-controls">
          <label class="inline">
            <span>{t('spectrum.frequency')}</span>
            <input
              type="number"
              min="20"
              max="10000"
              step="10"
              size="6"
              bind:value={spectrumFrequency}
            />
          </label>
          <label class="inline">
            <span>{t('spectrum.amplitude')}</span>
            <input type="number" min="0.001" step="0.01" size="6" bind:value={spectrumAmplitude} />
          </label>
          <button
            type="button"
            disabled={spectrumRunning || !(spectrumFrequency > 0) || !(spectrumAmplitude > 0)}
            onclick={measureSpectrum}
            >{spectrumRunning ? t('spectrum.running') : t('spectrum.measure')}</button
          >
        </div>
        {#if spectrumResult && !spectrumResult.ok}
          <p class="note" role="alert">{spectrumErrorText(spectrumResult.reason)}</p>
        {/if}
        <canvas
          bind:this={spectrumCanvas}
          class="screen"
          role="img"
          aria-label={t('spectrum.screen')}
        ></canvas>
        <p class="note">{t('spectrum.axis')}</p>
        {#if spectrumResult?.ok}
          {@const analysis = spectrumResult.analysis}
          {#if spectrumResult.failedSteps > 0}
            <p class="note" role="alert">
              {t('spectrum.failed', {
                failed: String(spectrumResult.failedSteps),
                total: String(spectrumResult.totalSteps),
              })}
            </p>
          {/if}
          <p class="note">
            {t('spectrum.measured', { frequency: formatSi(analysis.frequency, 'Hz') })}
          </p>
          <table class="readout">
            <tbody>
              <tr>
                <th>{t('spectrum.fundamental')}</th>
                <td>{formatSi(analysis.fundamental, 'V')}</td>
                <td>{decibels(ratioToDb(analysis.fundamental))} V</td>
              </tr>
              <tr>
                <th>{t('spectrum.thd')}</th>
                <td>{percent(analysis.thd)}</td>
                <td>{decibels(ratioToDb(analysis.thd))}</td>
              </tr>
              <tr>
                <th>{t('spectrum.thdn')}</th>
                <td>{percent(analysis.thdPlusNoise)}</td>
                <td>{decibels(ratioToDb(analysis.thdPlusNoise))}</td>
              </tr>
            </tbody>
          </table>
          <table class="readout">
            <thead>
              <tr>
                <th>{t('spectrum.harmonic')}</th>
                <th>{t('spectrum.frequencyColumn')}</th>
                <th>{t('spectrum.level')}</th>
                <th>{t('spectrum.relative')}</th>
              </tr>
            </thead>
            <tbody>
              {#each analysis.harmonics as harmonic (harmonic.order)}
                <tr>
                  <td>{harmonic.order}</td>
                  <td>{formatSi(harmonic.frequency, 'Hz')}</td>
                  <td>{formatSi(harmonic.level, 'V')}</td>
                  <td>{decibels(ratioToDb(harmonic.level / analysis.fundamental))}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
      </section>

      <section class="scope spectrum response" hidden={!showResponse}>
        <h2>{t('response.title')}</h2>
        <p class="note">{t('response.hint')}</p>
        <div class="scope-controls">
          <label class="inline">
            <span>{t('response.start')}</span>
            <input
              type="number"
              min="1"
              max={RESPONSE_MAX_FREQUENCY}
              size="6"
              bind:value={responseStart}
            />
          </label>
          <label class="inline">
            <span>{t('response.end')}</span>
            <input
              type="number"
              min="1"
              max={RESPONSE_MAX_FREQUENCY}
              size="6"
              bind:value={responseEnd}
            />
          </label>
          <label class="inline">
            <span>{t('response.density')}</span>
            <input type="number" min="1" max="30" size="3" bind:value={responseDensity} />
          </label>
          <label class="inline">
            <span>{t('response.amplitude')}</span>
            <input type="number" min="0.001" step="0.01" size="6" bind:value={responseAmplitude} />
          </label>
          <button
            type="button"
            disabled={responseRunning || !responseValid}
            onclick={measureResponse}
            >{responseRunning
              ? t('response.running', { done: String(responseDone), total: String(responseTotal) })
              : t('response.measure')}</button
          >
        </div>
        {#if responseError}
          <p class="note" role="alert">{spectrumErrorText(responseError)}</p>
        {/if}
        <canvas
          bind:this={responseCanvas}
          class="screen"
          role="img"
          aria-label={t('response.screen')}
        ></canvas>
        <p class="note">{t('response.axis')}</p>
        <p class="note">{t('response.note')}</p>
        {#if responseFailed > 0}
          <p class="note" role="alert">{t('response.failed', { failed: String(responseFailed) })}</p>
        {/if}
        {#if responseCorners}
          <p class="note">
            {t('response.peak', {
              gain: `${responseCorners.peakDb.toFixed(1)} dB`,
              frequency: formatSi(responseCorners.peakFrequency, 'Hz'),
            })}
          </p>
          {#if responseCorners.low !== null}
            <p class="note">{t('response.low', { frequency: formatSi(responseCorners.low, 'Hz') })}</p>
          {/if}
          {#if responseCorners.high !== null}
            <p class="note">
              {t('response.high', { frequency: formatSi(responseCorners.high, 'Hz') })}
            </p>
          {/if}
        {/if}
      </section>
  </div>

  <footer>
    <span>{t('footer.version', { version })}</span>
    <span>{t('footer.license')}</span>
  </footer>
</main>

<HelpDialog
  bind:open={helpOpen}
  bind:topic={helpTopic}
  {locale}
  shortcuts={t('hint.shortcuts')}
  labels={{
    title: t('help.title'),
    guide: t('help.guide'),
    tutorials: t('help.tutorials'),
    shortcuts: t('help.shortcuts'),
    close: t('help.close'),
  }}
/>

<style>
  /* The values here are for the first paint: the theme (theme.ts) sets all of them. */
  :global(:root) {
    color-scheme: light dark;
    --bg: #eef1f5;
    --surface: #ffffff;
    --surface-2: #e4e9f0;
    --border: #c5ced9;
    --ink: #1b2430;
    --muted: #5b6778;
    --accent: #0a6fa8;
    --accent-ink: #ffffff;
    --paper: #ffffff;
    --grid: #d3dae3;
    --error: #c62828;
    --warning: #9a6700;
    --led: #e5383b;
    --radius: 6px;
    --font: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  }

  @media (prefers-color-scheme: dark) {
    :global(:root) {
      --bg: #0d1117;
      --surface: #151b23;
      --surface-2: #232c38;
      --border: #2f3a48;
      --ink: #e6edf3;
      --muted: #8b98a9;
      --accent: #4cc9f0;
      --accent-ink: #06202b;
      --paper: #10151c;
      --grid: #2b3440;
      --error: #ff7b72;
      --warning: #e3b341;
    }
  }

  :global(body) {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--font);
  }

  main {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-height: 100vh;
    max-width: 120rem;
    margin: 0 auto;
    padding: 1rem;
  }

  header,
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  h1 {
    margin: 0;
    font-size: 1.5rem;
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }

  label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .status,
  .hint {
    margin: 0;
    font-size: 0.875rem;
    color: var(--muted);
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .group {
    display: inline-flex;
    gap: 0.25rem;
  }

  .separator {
    width: 1px;
    align-self: stretch;
    background: var(--border);
  }

  button,
  select,
  input[type='text'],
  input[type='number'] {
    font: inherit;
    color: var(--ink);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }

  button {
    padding: 0.4rem 0.75rem;
    cursor: pointer;
  }

  select,
  input[type='text'],
  input[type='number'] {
    padding: 0.3rem 0.4rem;
  }

  button:hover:not(:disabled) {
    border-color: var(--accent);
  }

  button:focus-visible,
  select:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
  }

  .header-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
  }

  .wordmark {
    display: inline-flex;
    align-items: baseline;
    letter-spacing: 0.01em;
    font-size: 1.4rem;
    line-height: 1;
  }

  .wordmark .in {
    font-weight: 800;
    color: var(--accent);
  }

  .wordmark .sound {
    font-weight: 300;
  }

  .wordmark .bench {
    font-weight: 700;
  }

  .shell {
    display: flex;
    gap: 1rem;
    align-items: flex-start;
  }

  .sidebar {
    flex: none;
    box-sizing: border-box;
    width: 22rem;
    max-width: 100%;
    position: sticky;
    top: 0.5rem;
    max-height: calc(100vh - 1rem);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: calc(var(--radius) + 2px);
  }

  .properties,
  .scope {
    padding: 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: calc(var(--radius) + 2px);
  }

  .sidebar h2 {
    margin-bottom: 0.35rem;
  }

  .workspace {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    align-items: flex-start;
  }

  .strum.strummed {
    animation: strummed 0.35s ease-out;
  }

  @keyframes strummed {
    0% {
      transform: translateY(2px) scale(0.94);
      box-shadow: 0 0 0 0 var(--accent, currentColor);
    }
    100% {
      transform: none;
      box-shadow: 0 0 0 8px transparent;
    }
  }

  .instruments section[hidden] {
    display: none;
  }

  .instruments {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(26rem, 1fr));
    gap: 1.5rem;
    align-items: start;
  }

  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 1rem;
  }

  .shortcuts summary {
    cursor: pointer;
    font-size: 0.85rem;
    opacity: 0.8;
  }

  .shortcuts .hint {
    margin: 0.25rem 0 0;
  }

  @media (max-width: 60rem) {
    .shell {
      flex-direction: column;
    }
    .sidebar {
      position: static;
      width: 100%;
      max-height: none;
    }
  }

  .palette {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    flex: none;
    width: 9.5rem;
  }

  .editing-sub {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.5rem;
    padding: 0.4rem 0.75rem;
    background: var(--accent);
    color: var(--accent-ink);
    border-radius: var(--radius);
  }

  .sub-edit {
    margin-bottom: 0.75rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .sub-edit h3 {
    margin: 0.5rem 0 0.25rem;
    font-size: 0.85rem;
  }

  .ports {
    margin: 0 0 0.5rem;
    padding: 0;
    list-style: none;
  }

  .ports li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.15rem 0;
  }

  .expose {
    margin-top: 0.15rem;
    font-size: 0.8rem;
    color: var(--muted);
  }

  .palette-title {
    margin: 0.5rem 0 0;
    font-size: 0.85rem;
    color: var(--muted);
  }

  .palette-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.35rem;
  }

  .palette .part {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 3rem;
    padding: 0.25rem;
  }

  .palette .part svg {
    width: 100%;
    height: 100%;
  }

  .toolbar button:has(.icon) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.35rem 0.5rem;
  }


  .properties {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    flex: none;
    box-sizing: border-box;
    width: 21rem;
    max-width: 100%;
  }

  .component-title {
    margin: 0;
    font-weight: 600;
  }

  .param label.stacked {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.25rem;
  }

  .param label.inline {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .param-row {
    display: flex;
    gap: 0.25rem;
  }

  .value {
    opacity: 0.8;
  }

  .canvas-column {
    flex: 1;
    min-width: 18rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .canvas {
    width: 100%;
    height: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    touch-action: none;
    user-select: none;
    color: var(--ink);
  }

  .paper {
    fill: var(--paper);
  }

  .canvas.pan {
    cursor: grab;
  }
  .canvas.panning {
    cursor: grabbing;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .zoom-value {
    min-width: 3.5rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .grid-dot {
    fill: var(--grid);
  }

  .wire {
    stroke: var(--ink);
    stroke-width: 2;
    stroke-linecap: round;
  }

  .wire.selected,
  .label.selected {
    stroke: var(--accent);
    color: var(--accent);
  }

  .wire.preview {
    stroke: var(--accent);
    stroke-dasharray: 4 3;
  }

  .component.selected {
    color: var(--accent);
  }

  .band.crossing {
    stroke-dasharray: none;
    fill: color-mix(in srgb, #2ea043 15%, transparent);
    stroke: #2ea043;
  }
  .band {
    fill: color-mix(in srgb, var(--accent, #3b82f6) 15%, transparent);
    stroke: var(--accent, #3b82f6);
    stroke-dasharray: 4 3;
    stroke-width: 1;
    pointer-events: none;
  }
  .selection-box {
    fill: none;
    stroke: var(--accent);
    stroke-dasharray: 4 3;
  }

  .pin {
    fill: var(--paper);
    stroke: var(--ink);
  }

  .pin.unconnected {
    stroke: var(--error);
    fill: var(--error);
  }

  .junction,
  .label-dot {
    fill: var(--ink);
  }

  .ground {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
  }

  .name {
    fill: currentColor;
    font-size: 12px;
  }

  .name.movable {
    cursor: move;
  }

  .name.moving {
    opacity: 0.6;
  }

  .ghost {
    opacity: 0.45;
    pointer-events: none;
  }

  .cursor {
    fill: none;
    stroke: var(--accent);
    pointer-events: none;
  }

  .issues ul {
    margin: 0;
    padding-left: 1.25rem;
  }

  .issues p {
    margin: 0;
  }

  .issues .error {
    color: var(--error);
  }

  .guitar {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.35rem;
  }
  .audio {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.25rem;
    align-items: center;
  }
  .audio h2,
  .audio .note {
    flex-basis: 100%;
    margin: 0;
  }
  .audio .note {
    opacity: 0.7;
  }
  .toolbar label.inline,
  .audio label.inline {
    display: inline-flex;
    gap: 0.35rem;
    align-items: center;
  }
  .file-message.error,
  .dc .error {
    color: var(--error);
  }
  .dc h3 {
    margin: 0.6rem 0 0.2rem;
    font-size: 0.9rem;
  }
  .dc ul {
    margin: 0;
    padding-left: 1.2rem;
  }
  .dc .note {
    opacity: 0.7;
  }
  .issues .warning {
    color: var(--warning);
  }

  .scope {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .scope h2,
  .scope .note {
    margin: 0;
  }
  .scope .note {
    opacity: 0.7;
  }
  .scope-nets,
  .scope-buttons,
  .panel-edit {
    margin-top: 0.5rem;
  }
  .panel .note {
    font-size: 0.85rem;
    margin: 0.5rem 0;
  }
  .panel-labels {
    list-style: none;
    margin: 0 0 0.5rem;
    padding: 0;
    display: grid;
    gap: 0.25rem;
  }
  .panel-labels label {
    display: grid;
    grid-template-columns: 5rem 1fr;
    gap: 0.5rem;
    align-items: center;
  }
  .scope-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    align-items: center;
  }
  .scope label.inline {
    display: inline-flex;
    gap: 0.35rem;
    align-items: center;
  }
  .scope .screen {
    width: 100%;
    max-width: 760px;
    aspect-ratio: 5 / 4;
    border-radius: 4px;
    background: #101418;
  }
  .spectrum .screen {
    aspect-ratio: 2 / 1;
  }
  .swatch {
    display: inline-block;
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 2px;
  }
  .readout {
    border-collapse: collapse;
    font-size: 0.875rem;
  }
  .readout th,
  .readout td {
    padding: 0.15rem 0.75rem 0.15rem 0;
    text-align: left;
    font-variant-numeric: tabular-nums;
  }

  footer {
    font-size: 0.875rem;
    opacity: 0.75;
  }
</style>
