import { strictEqual, ok, deepStrictEqual } from "node:assert";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { HostPackage, LaunchConfig } from "../runtime/host";
import { createCurrentUiFixture } from "./current-ui-fixtures";

interface InstalledHostApi {
	readLaunchConfig(configPath: string): LaunchConfig;
}

interface SlashSuggestion {
	value: string;
	label: string;
	description?: string;
	icon?: string;
	iconName?: string;
	nativeDetail?: string;
	state?: string;
	hint?: string;
}

interface TuiBuiltinCommand {
	name: string;
	description?: string;
	aliases?: readonly string[];
	icon?: string;
	iconName?: string;
	argumentHint?: string;
	allowArgs?: boolean;
	subcommands?: readonly { name: string; description: string }[];
	getArgumentCompletions?: (prefix: string) => SlashSuggestion[] | null | Promise<SlashSuggestion[] | null>;
}

interface InternalBuiltinCommand {
	name: string;
	description: string;
	aliases?: readonly string[];
	subcommands?: readonly { name: string; description: string }[];
	handleTui?: unknown;
}

interface HostSlashRegistry {
	BUILTIN_SLASH_COMMAND_DEFS: readonly TuiBuiltinCommand[];
	BUILTIN_SLASH_COMMANDS: readonly TuiBuiltinCommand[];
	BUILTIN_SLASH_COMMANDS_INTERNAL: readonly InternalBuiltinCommand[];
}

interface SlashCompletionResult {
	items: SlashSuggestion[];
	prefix: string;
}

interface CombinedAutocompleteProvider {
	getSuggestions(lines: string[], cursorLine: number, cursorCol: number): Promise<SlashCompletionResult | null>;
	trySyncSlashCompletion(textBeforeCursor: string): SlashCompletionResult | null;
	applyCompletion(
		lines: string[],
		cursorLine: number,
		cursorCol: number,
		item: SlashSuggestion,
		prefix: string,
	): { lines: string[]; cursorLine: number; cursorCol: number };
}

interface CombinedAutocompleteApi {
	CombinedAutocompleteProvider: new (commands: TuiBuiltinCommand[], basePath: string) => CombinedAutocompleteProvider;
}

interface InstalledExtensionApi {
	preparePreloadDisplayTranslations(launchConfig: LaunchConfig, configPath: string): Promise<void>;
	wrapSlashCommandAutocomplete(current: unknown, definitions: unknown, dictionary: unknown): unknown;
	default(api: unknown): Promise<void>;
}

interface HostFileSlashCommand {
	name: string;
	description: string;
	argumentHint?: string;
	source: string;
}

interface HostSlashCommandLoader {
	loadSlashCommands(options: {
		cwd: string;
		extensionRoots: {
			explicit: readonly string[];
			mode: "merge" | "explicit-only";
			configured: readonly string[];
			configuredLevel: "user" | "project";
		};
	}): Promise<HostFileSlashCommand[]>;
}

interface HostCustomCommand {
	name: string;
	description: string;
	getArgumentCompletions?: (prefix: string, cwd: string) => SlashSuggestion[] | null | Promise<SlashSuggestion[] | null>;
}

interface HostCustomCommandModule {
	GreenCommand: new (api: { cwd: string }) => HostCustomCommand;
	ReviewCommand: new (api: { cwd: string }) => HostCustomCommand;
	AnnotateCommand: new (api: { cwd: string }) => HostCustomCommand;
}

interface SettingsSurfaceOption {
	value: string;
	label: string;
	description?: string;
}

type SettingsSurfaceOptions = readonly SettingsSurfaceOption[] | "runtime";

interface SettingsUiMetadata {
	tab?: string;
	group?: string;
	label?: string;
	description?: string;
	warning?: string;
	condition?: string;
	options?: SettingsSurfaceOptions;
}
interface HostSetting {
	id: string;
	type: string;
	default: unknown;
	enumValues: unknown;
	isCredential?: boolean;
	envName?: string;
	envValue(): unknown;
	ui?: SettingsUiMetadata;
}

interface RawSettingDescription {
	path: string;
	ui: NonNullable<HostSetting["ui"]>;
	descriptor: PropertyDescriptor | undefined;
	source: string;
}

interface RawSettingDisplayMetadata {
	path: string;
	type: string;
	defaultValue: unknown;
	enumValues: unknown;
	credential: boolean | undefined;
	tab: string | undefined;
	condition: string | undefined;
	label: string | undefined;
	group: string | undefined;
	warning: string | undefined;
	options: SettingsSurfaceOptions | undefined;
}

interface LogicalSettingSnapshot {
	id: string;
	type: string;
	default: unknown;
	enumValues: unknown;
	credential: boolean | undefined;
	tab: string | undefined;
	condition: string | undefined;
	optionValues: readonly string[] | "runtime" | undefined;
}

interface SettingsSurfaceEntry {
	path: string;
	type: string;
	defaultValue: unknown;
	enumValues?: unknown;
	credential?: boolean;
	condition?: () => boolean;
	ui?: SettingsUiMetadata;
}

interface SettingsSurfaceHost {
	entries: readonly SettingsSurfaceEntry[];
	get(path: string): unknown;
}

interface SettingsUiModule {
	createSettingsHost(): SettingsSurfaceHost;
}

interface CurrentSettingsWindowModule {
	SettingsWindow(props: {
		context: { settings: SettingsSurfaceHost; availableThinkingLevels: readonly string[]; availableThemes: readonly string[]; providers: readonly string[] };
		callbacks: { onChange(path: string, value: unknown): void; onCancel(): void };
	}): unknown;
}

interface ThemeModule {
	initThemeSync(preset: "ascii" | "unicode" | "nerd"): void;
}

interface KeyHintModule {
	formatKeyHint(key: string): string;
	formatKeyHints(keys: readonly string[]): string;
}

function isAutocompleteProvider(value: unknown): value is CombinedAutocompleteProvider {
	return (
		typeof value === "object" &&
		value !== null &&
		"getSuggestions" in value &&
		typeof value.getSuggestions === "function" &&
		"trySyncSlashCompletion" in value &&
		typeof value.trySyncSlashCompletion === "function" &&
		"applyCompletion" in value &&
		typeof value.applyCompletion === "function"
	);
}

function requireAutocompleteProvider(value: unknown): CombinedAutocompleteProvider {
	if (!isAutocompleteProvider(value)) throw new Error("Installed slash wrapper returned an invalid autocomplete provider");
	return value;
}

function assertSameSlashSelection(base: SlashCompletionResult, wrapped: SlashCompletionResult): void {
	strictEqual(wrapped.prefix, base.prefix);
	deepStrictEqual(
		wrapped.items.map(item => ({
			value: item.value,
			label: item.label,
			icon: item.icon,
			iconName: item.iconName,
			state: item.state,
			hint: item.hint,
		})),
		base.items.map(item => ({
			value: item.value,
			label: item.label,
			icon: item.icon,
			iconName: item.iconName,
			state: item.state,
			hint: item.hint,
		})),
	);
}

function readRawSettingDescription(description: RawSettingDescription): string {
	const value = description.descriptor?.get
		? description.descriptor.get.call(description.ui)
		: description.source;
	if (typeof value !== "string") throw new Error(`Real settings description is not a string: ${description.path}`);
	return value;
}

function readRawSettingDescriptions(settings: readonly HostSetting[]): RawSettingDescription[] {
	const descriptions: RawSettingDescription[] = [];
	for (const setting of settings) {
		const ui = setting.ui;
		if (!ui) continue;
		const descriptor = Object.getOwnPropertyDescriptor(ui, "description");
		const source = descriptor?.get ? descriptor.get.call(ui) : ui.description;
		if (typeof source !== "string") throw new Error(`Real settings description is not a string: ${setting.id}`);
		descriptions.push({ path: setting.id, ui, descriptor, source });
	}
	return descriptions;
}

function readRawSettingDisplayMetadata(settings: readonly HostSetting[]): RawSettingDisplayMetadata[] {
	const metadata: RawSettingDisplayMetadata[] = [];
	for (const setting of settings) {
		const ui = setting.ui;
		if (!ui) continue;
		const rawOptions = ui.options;
		const options = Array.isArray(rawOptions)
			? rawOptions.map(option => ({ value: option.value, label: option.label, description: option.description }))
			: rawOptions;
		metadata.push({
			path: setting.id,
			type: setting.type,
			defaultValue: setting.default,
			enumValues: setting.enumValues,
			credential: setting.isCredential,
			tab: ui.tab,
			condition: ui.condition,
			label: ui.label,
			group: ui.group,
			warning: ui.warning,
			options,
		});
	}
	return metadata;
}

function readLogicalSettingsSnapshot(settings: readonly HostSetting[]): LogicalSettingSnapshot[] {
	const snapshots: LogicalSettingSnapshot[] = [];
	for (const setting of settings) {
		const rawOptions = setting.ui?.options;
		snapshots.push({
			id: setting.id,
			type: setting.type,
			default: setting.default,
			enumValues: setting.enumValues,
			credential: setting.isCredential,
			tab: setting.ui?.tab,
			condition: setting.ui?.condition,
			optionValues: rawOptions === "runtime" ? rawOptions : rawOptions?.map(option => option.value),
		});
	}
	return snapshots;
}

function translateDictionaryText(dictionary: Record<string, string>, source: string): string {
	return Object.hasOwn(dictionary, source) ? dictionary[source] ?? source : source;
}

function assertTranslatedSettingsMetadata(
	surface: SettingsSurfaceHost,
	sources: readonly RawSettingDisplayMetadata[],
	dictionary: Record<string, string>,
): void {
	for (const source of sources) {
		const entry = surface.entries.find(candidate => candidate.path === source.path);
		if (!entry) throw new Error(`Missing real settings entry: ${source.path}`);
		strictEqual(entry.type, source.type, `${source.path} type`);
		deepStrictEqual(entry.defaultValue, source.defaultValue, `${source.path} default`);
		deepStrictEqual(entry.enumValues, source.enumValues, `${source.path} enum values`);
		strictEqual(entry.credential, source.credential, `${source.path} credential flag`);
		strictEqual(entry.ui?.tab, source.tab, `${source.path} tab ID`);
		strictEqual(entry.ui?.condition, source.condition, `${source.path} condition ID`);
		strictEqual(typeof entry.condition, source.condition === undefined ? "undefined" : "function", `${source.path} condition handler`);
		for (const key of ["label", "group", "warning"] as const) {
			const text = source[key];
			if (text !== undefined) {
				strictEqual(entry.ui?.[key], translateDictionaryText(dictionary, text), `${source.path} ${key}`);
			}
		}

		if (source.options === "runtime") {
			strictEqual(entry.ui?.options, "runtime", `${source.path} runtime options`);
			continue;
		}
		if (source.options === undefined) {
			strictEqual(entry.ui?.options, undefined, `${source.path} options`);
			continue;
		}
		const options = entry.ui?.options;
		if (options === undefined || options === "runtime") throw new Error(`Missing real settings options: ${source.path}`);
		strictEqual(options.length, source.options.length, `${source.path} option count`);
		for (const [index, sourceOption] of source.options.entries()) {
			const option: SettingsSurfaceOption | undefined = options[index];
			if (!option) throw new Error(`Missing real settings option: ${source.path}[${index}]`);
			strictEqual(option.value, sourceOption.value, `${source.path} option ${index} value`);
			const label = sourceOption.label === sourceOption.value
				? sourceOption.label
				: translateDictionaryText(dictionary, sourceOption.label);
			strictEqual(option.label, label, `${source.path} option ${index} label`);
			const description = sourceOption.description === undefined
				? undefined
				: translateDictionaryText(dictionary, sourceOption.description);
			strictEqual(option.description, description, `${source.path} option ${index} description`);
		}
	}
}

function renderTemplate(template: string, values: Record<string, string>): string {
	let result = template;
	for (const [name, value] of Object.entries(values)) result = result.replaceAll(`{${name}}`, () => value);
	return result;
}

function renderDictionaryTemplate(dictionary: Record<string, string>, key: string, values: Record<string, string>): string {
	const translated = Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
	if (typeof translated !== "string" || translated.length === 0) throw new Error(`Missing settings template translation: ${key}`);
	return renderTemplate(translated, values);
}

// Static sources can still match the host's canonical key-hint template; preserve their literal hints.
function captureTemplateValues(source: string, template: string): Record<string, string> | undefined {
	const parts: string[] = [];
	const names: string[] = [];
	const placeholders = /\{([^{}]+)\}/g;
	let templateOffset = 0;
	for (const match of template.matchAll(placeholders)) {
		const name = match[1];
		if (name === undefined || match.index === undefined) return undefined;
		parts.push(template.slice(templateOffset, match.index));
		names.push(name);
		templateOffset = match.index + match[0].length;
	}
	if (names.length === 0) return undefined;
	parts.push(template.slice(templateOffset));
	const first = parts[0];
	if (first === undefined || !source.startsWith(first)) return undefined;
	const captures: Record<string, string> = {};
	let sourceOffset = first.length;
	for (let index = 0; index < names.length; index++) {
		const name = names[index];
		const suffix = parts[index + 1];
		if (name === undefined || suffix === undefined) return undefined;
		let end: number;
		if (suffix.length > 0) end = source.indexOf(suffix, sourceOffset);
		else if (index === names.length - 1) end = source.length;
		else return undefined;
		if (end <= sourceOffset) return undefined;
		const value = source.slice(sourceOffset, end);
		if (Object.hasOwn(captures, name) && captures[name] !== value) return undefined;
		captures[name] = value;
		sourceOffset = end + suffix.length;
	}
	return sourceOffset === source.length ? captures : undefined;
}

function translatedSettingDescription(
	description: RawSettingDescription,
	templateKeys: string | readonly string[] | undefined,
	captures: Record<string, string>,
	dictionary: Record<string, string>,
): string {
	const source = readRawSettingDescription(description);
	const candidates = typeof templateKeys === "string" ? [templateKeys] : templateKeys;
	if (candidates) {
		for (const key of candidates) {
			if (description.descriptor?.get && source === renderTemplate(key, captures)) {
				return renderDictionaryTemplate(dictionary, key, captures);
			}
			if (!description.descriptor?.get) {
				const sourceCaptures = captureTemplateValues(source, key);
				if (sourceCaptures) return renderDictionaryTemplate(dictionary, key, sourceCaptures);
			}
		}
	}
	const translated = Object.hasOwn(dictionary, source) ? dictionary[source] : undefined;
	if (typeof translated === "string" && translated.length > 0) return translated;
	if (description.descriptor?.get) {
		throw new Error(`Unsupported real settings getter description source for ${description.path}: ${source}`);
	}
	if (candidates) throw new Error(`Missing exact dictionary translation for static settings description ${description.path}: ${source}`);
	return source;
}

async function renderCurrentSettingsSurface(
	host: HostPackage,
	settings: SettingsSurfaceHost,
	tabIds: readonly string[],
	dictionary: Record<string, string>,
): Promise<string> {
	const fixture = await createCurrentUiFixture(host);
	const window = await fixture.loadModule("src/ui/overlays/settings/settings.tsx") as CurrentSettingsWindowModule;
	const component = fixture.render(() => window.SettingsWindow({
		context: { settings, availableThinkingLevels: [], availableThemes: ["dark"], providers: [] },
		callbacks: {
			onChange() { throw new Error("Rendering must not change stored settings"); },
			onCancel() {},
		},
	}), { width: 160, height: 60 });
	try {
		const rendered = component.text;
		const prefs = component.nodes("prefs")[0];
		if (!prefs) throw new Error("The real SettingsWindow did not render a prefs node");
		const pages = prefs.props().pages as readonly { id: string; label: string }[];
		deepStrictEqual(pages.slice(0, tabIds.length).map(page => page.id), tabIds);
		const expectedPages: Record<string, readonly [string, string]> = {
			appearance: ["Appearance", "Theme, composer, status line and how the transcript renders."],
			model: ["Model", "Thinking, sampling, the system prompt, retries and the helper models."],
			interaction: ["Interaction", "Input, approvals, notifications, speech and what happens at startup."],
			context: ["Context", "What the model sees, and when and how the conversation compacts."],
			memory: ["Memory", "What omp remembers across sessions and where it keeps it."],
			files: ["Files", "How files are read, summarized and edited, and the language servers."],
			shell: ["Shell", "The bash tool and the eval runtimes."],
			tools: ["Tools", "Which tools the model has, their limits and the external integrations."],
			tasks: ["Tasks", "Modes, subagents, isolation and custom commands."],
			providers: ["Providers", "Services, provider protocols, timeouts and privacy."],
		};
		for (const id of tabIds) {
			const expected = expectedPages[id];
			if (!expected) throw new Error(`Unknown settings page: ${id}`);
			strictEqual(pages.find(page => page.id === id)?.label, dictionary[expected[0]], `${id} page label`);
			ok(component.dispatch(prefs, { type: "action", act: "page", value: id, mods: [] }));
			strictEqual(prefs.props().page, id, `${id} page ID`);
			strictEqual(prefs.props().lead, dictionary[expected[1]], `${id} page lead`);
		}
		return rendered;
	} finally {
		component.dispose();
	}
}
// Canonical key-hint templates mirror the host's template-first description translation.
const getterDescriptionTemplateKeys: Record<string, string | readonly string[]> = {
	"tui.codexResetFireworks": "Celebrate unscheduled Codex weekly usage resets and newly banked saved resets with a top-third fireworks overlay that remains until {escape}",
	"tui.screen": "Where the session draws in a plain terminal (Tern draws its own): inline keeps the transcript in terminal scrollback; fullscreen uses the alternate screen with the composer pinned to the bottom and the transcript scrolled in omp (PgUp/PgDn, Ctrl+Home/Ctrl+End, mouse wheel), written to the terminal on exit unless Fullscreen Exit Transcript is off. Drag to select text; double-click selects a word, triple-click a line. {shift}+drag (Option+drag in iTerm2) bypasses omp selection",
	"tui.mouse": [
		"Capture mouse clicks in the main session so live subagent cards and HUD rows focus on click, with a hover highlight on the target. Native text selection becomes {shift}+drag and wheel scroll becomes {shift}+wheel while on",
		"Capture mouse clicks in the main session so live subagent cards and HUD rows focus on click, with a hover highlight on the target, and clicks on extension-owned links reach their extension (the link-hint key picks them without the mouse). Native text selection becomes {shift}+drag and wheel scroll becomes {shift}+wheel while on",
		"Capture mouse clicks in the main session so live subagent cards and HUD rows focus on click, with a hover highlight on the target. Native text selection becomes {shift}+drag while on, and mouse capture stops wheel scrolling — the terminal reports wheel ticks to omp instead — so scroll with the terminal's keyboard scrollback keys, or turn this off",
		"Capture mouse clicks in the main session so live subagent cards and HUD rows focus on click, with a hover highlight on the target, and clicks on extension-owned links reach their extension (the link-hint key picks them without the mouse). Native text selection becomes {shift}+drag while on, and mouse capture stops wheel scrolling — the terminal reports wheel ticks to omp instead — so scroll with the terminal's keyboard scrollback keys, or turn this off",
		"Capture mouse clicks in the main session so live subagent cards and HUD rows focus on click, with a hover highlight on the target, and clicks on extension-owned links reach their extension (the link-hint key picks them without the mouse). Native text selection becomes {shift}+drag while on, and in inline mode mouse capture stops native wheel scrolling — the terminal reports wheel ticks to omp instead — so scroll with the terminal's keyboard scrollback keys, or turn this off",
	],
	"composer.predictionAlternatives": "Ask for up to four distinct predictions instead of one, most likely first. The ghost text shows the first one your draft matches; after inserting one, press {tab} again to pick another. The same single request returns a few more output tokens",
	"tui.vimMode": "Modal prompt editing. {escape} leaves Insert mode; Normal mode has hjkl, 0, $, ^, w, b, e, gg, G, counts, x/D/C, dd/yy, p and u; operators take motions or text objects (diw, ca(, dap); v/V start a Visual selection that y copies and d deletes",
	"composer.recallClearedDrafts": "Keep drafts cleared with {ctrlC} in local {upDown} history until exit; disabling affects future clears",
	doubleEscapeAction: "What pressing {escape} twice with an empty editor does: open the transcript rewind selector, open the session tree, or nothing",
	"spelling.autocomplete": "Show predicted word completions as inline hints: {tab} accepts with a space, {right} without",
	"input.confirmExit": "What {ctrlD} on an empty editor does before quitting: nothing (quit at once), require a second press within a moment, or ask for confirmation",
	"input.confirmClear": "What {ctrlC} on a non-empty prompt does before clearing it: nothing (clear at once), require a second press within a moment, or ask for confirmation",
	"input.confirmInterrupt": "{escape} on a running main-agent turn asks before stopping it; the stop control still stops at once",
	"composer.predictions": "After a completed turn, ask the active model to predict your next message and show it as ghost text in the empty composer; {tab} or {right} inserts it without sending. Extra usage: every completed turn sends one more billed request over the whole conversation (counted in /stats)",
	"retry.waitForUsageReset": [
		"When a provider reports usage-limit exhaustion with a reset time (5-hour or weekly quota windows on any provider), sleep until the reset instead of failing fast past retry.maxDelayMs. Waits are abortable ({escape}) but also hold subagents, so leave off for unattended runs.",
		"Usage-limit waits within retry.maxDelayMs are already allowed. Enable this to also wait past that cap when the provider reports a reset time, such as a 5-hour or weekly quota window. Waits are abortable ({escape}) but also hold subagents, so leave off for unattended runs.",
	],
};

const fallbackEnvNoteTemplate = "Unset, it falls back to ${envName}.";
const overrideEnvNoteTemplate = "${envName} overrides this setting while it is set.";

const configPath = process.env.OMP_ZH_CONFIG;
const root = process.env.PROBE_DIR;
if (!configPath || !root) throw new Error("Missing installed launch config or probe directory");

// These modules must resolve from the host selected by the installed launch.json, not the repository copy.
const installedHostPath = join(dirname(configPath), "host.ts");
const installedHost = await import(pathToFileURL(installedHostPath).href) as InstalledHostApi;
const launch: LaunchConfig = installedHost.readLaunchConfig(configPath);
const { host, extensionPath } = launch;
const currentUi = Bun.semver.satisfies(host.version, ">=19.2.0");
// Match launch.ts: register source hooks before any selected-host module can cache settings-ui.
const installedExtension = (await import(pathToFileURL(extensionPath).href)) as InstalledExtensionApi;
process.env.OMP_ZH_ENABLED = "1";
process.env.OMP_ZH_PROCESS_ID = String(process.pid);
await installedExtension.preparePreloadDisplayTranslations(launch, configPath);
const settingsModule = await import(pathToFileURL(Bun.resolveSync("@oh-my-pi/pi-coding-agent/config/settings", host.packageDir)).href);
try {
	const all = await import(pathToFileURL(host.allSettingsPath).href);
	const settings = all.orderedSettings() as HostSetting[];
	for (const setting of settings) {
		if (typeof setting.envName === "string") delete process.env[setting.envName];
	}
	const overrideEnvName = "PI_NO_THINKING_LOOP_GUARD";
	const overrideEnvValue = "1";
	const fallbackEnvName = "SEARXNG_ENDPOINT";
	const fallbackEnvValue = "https://searxng-fixture.invalid";
	process.env[overrideEnvName] = overrideEnvValue;
	process.env[fallbackEnvName] = fallbackEnvValue;
	await settingsModule.Settings.init({ cwd: root, agentDir: root, inMemory: true, readOnly: true });
	const defs = await import(pathToFileURL(host.settingsDefsPath).href);
	let theme: ThemeModule;
	if (currentUi) {
		const service = await import(pathToFileURL(Bun.resolveSync("@oh-my-pi/pi-coding-agent/ui/theme/service", host.packageDir)).href) as { initTheme(options: { symbolPreset: string }): void };
		theme = { initThemeSync: preset => service.initTheme({ symbolPreset: preset }) };
	} else {
		theme = await import(pathToFileURL(Bun.resolveSync("@oh-my-pi/pi-tui/theme/theme", host.packageDir)).href) as ThemeModule;
	}
	const settingTabIdsBefore = [...defs.SETTING_TABS] as string[];
	const nativeTabLeads = defs.TAB_LEADS as Record<string, string> | undefined;
	const nativeTabLeadsBefore = nativeTabLeads ? { ...nativeTabLeads } : undefined;
	const nativeTabLeadKeysBefore = nativeTabLeads ? Object.keys(nativeTabLeads) : undefined;
	const nativeTabMetadata = defs.TAB_METADATA as Record<string, { label: string; icon: string }> | undefined;
	const nativeTabMetadataBefore = Object.fromEntries(
		Object.entries(nativeTabMetadata ?? {}).map(([tab, metadata]) => [tab, { label: metadata.label, icon: metadata.icon }]),
	);
	const nativeTabGroups = defs.TAB_GROUPS as Record<string, readonly string[]>;
	const nativeTabGroupValuesBefore = Object.fromEntries(
		Object.entries(nativeTabGroups).map(([tab, groups]) => [tab, [...groups]]),
	);
	theme.initThemeSync("unicode");
	const dark = settings.find(setting => setting.ui?.label === "Dark Theme");
	if (!dark) throw new Error("real settings registry is missing Dark Theme metadata");
	const rawSettingDescriptions = readRawSettingDescriptions(settings);
	const rawSettingDisplayMetadata = readRawSettingDisplayMetadata(settings);
	const hasGetterDescriptionTemplate = rawSettingDescriptions.some(
		description => description.descriptor?.get && Object.hasOwn(getterDescriptionTemplateKeys, description.path),
	);
	const keyHints: KeyHintModule | undefined = hasGetterDescriptionTemplate
		? (await import(pathToFileURL(Bun.resolveSync(currentUi
			? "@oh-my-pi/pi-coding-agent/ui/keys/hints"
			: "@oh-my-pi/pi-tui/key-hint-format", host.packageDir)).href)) as KeyHintModule
		: undefined;
	// This path is static on the minimum host and getter-shaped on newer hosts.
	if (!rawSettingDescriptions.some(description => description.path === "spelling.autocomplete")) {
		throw new Error("The selected real settings host is missing spelling.autocomplete description metadata");
	}
	// Hosts with both newer settings must retain every current initialized-key description path.
	const hasCurrentDescriptionSet =
		rawSettingDescriptions.some(description => description.path === "composer.predictions") &&
		rawSettingDescriptions.some(description => description.path === "retry.waitForUsageReset");
	if (hasCurrentDescriptionSet) {
		for (const path of Object.keys(getterDescriptionTemplateKeys)) {
			if (path === "tui.screen" && !currentUi) continue;
			if (path === "input.confirmExit" && !Bun.semver.satisfies(host.version, ">=19.4.2")) continue;
			if ((path === "input.confirmClear" || path === "input.confirmInterrupt") && !Bun.semver.satisfies(host.version, ">=19.4.3")) continue;
			if (!rawSettingDescriptions.some(description => description.path === path)) {
				throw new Error(`Current settings host is missing initialized description metadata: ${path}`);
			}
		}
	}
	const loopGuard = settings.find(setting => setting.id === "model.loopGuard.enabled");
	const searchEndpoint = settings.find(setting => setting.id === "searxng.endpoint");
	if (!loopGuard || !searchEndpoint || typeof loopGuard.ui?.description !== "string" || typeof searchEndpoint.ui?.description !== "string") {
		throw new Error("real settings registry is missing the harmless environment fixtures");
	}
	const loopGuardSourceDescription = loopGuard.ui.description;
	const searchEndpointSourceDescription = searchEndpoint.ui.description;
	const logicalBefore = readLogicalSettingsSnapshot(settings);
	const groupArrays: Record<string, string[]> = { ...defs.TAB_GROUPS };
	const appearanceGroupsBefore = [...groupArrays.appearance];
	const loader = await import(pathToFileURL(Bun.resolveSync("@oh-my-pi/pi-coding-agent/extensibility/extensions/loader", host.packageDir)).href);
	ok(host.slashCommandsPath, "real host must expose its builtin slash registry");
	const slashRegistry = (await import(pathToFileURL(host.slashCommandsPath ?? "").href)) as HostSlashRegistry;
	const internalGoal = slashRegistry.BUILTIN_SLASH_COMMANDS_INTERNAL.find(command => command.name === "goal");
	const tuiGoal = slashRegistry.BUILTIN_SLASH_COMMAND_DEFS.find(command => command.name === "goal");
	ok(internalGoal && tuiGoal, "real registry must expose /goal descriptors");
	const goalDescription = "Toggle goal mode (persistent autonomous objective for this session)";
	const goalSetDescription = "Set or replace the goal";
	const dictionary = JSON.parse(readFileSync(launch.dictPath, "utf8")) as Record<string, string>;

	// The factory must ignore another PID even after this process's authorized preload registration.
	process.env.OMP_ZH_ENABLED = "1";
	process.env.OMP_ZH_PROCESS_ID = "-1";
	const disabledLoad = await loader.loadExtensions([extensionPath], root);
	deepStrictEqual(disabledLoad.errors, [], "ordinary process extension loading must succeed");
	strictEqual(dark.ui?.label, "Dark Theme");
	for (const description of rawSettingDescriptions) {
		strictEqual(description.ui.description, description.source, `mismatched PID must preserve ${description.path} description`);
	}
	strictEqual(tuiGoal.description, goalDescription, "a mismatched PID must keep canonical slash descriptions in English");
	strictEqual(defs.TAB_LEADS, nativeTabLeads, "a mismatched PID must leave native page leads untouched");
	deepStrictEqual(defs.SETTING_TABS, settingTabIdsBefore, "a mismatched PID must leave native tab IDs untouched");
	if (nativeTabLeadsBefore) deepStrictEqual(nativeTabLeads, nativeTabLeadsBefore);
	process.env.OMP_ZH_PROCESS_ID = String(process.pid);
	const translatedLoad = await loader.loadExtensions([extensionPath], root);
	deepStrictEqual(translatedLoad.errors, [], "real extension loader must bind the installed extension");
	strictEqual(translatedLoad.extensions.length, 1);
	strictEqual(defs.TAB_LEADS, nativeTabLeads, "translation must preserve the selected host lead map identity");
	deepStrictEqual(defs.SETTING_TABS, settingTabIdsBefore, "translation must preserve native tab IDs");
	if (nativeTabLeads && nativeTabLeadKeysBefore) deepStrictEqual(Object.keys(nativeTabLeads), nativeTabLeadKeysBefore);
	strictEqual(defs.TAB_METADATA, nativeTabMetadata, "translation must preserve native tab metadata identity");
	strictEqual(defs.TAB_GROUPS, nativeTabGroups, "translation must preserve native tab groups identity");
	for (const [tab, source] of Object.entries(nativeTabMetadataBefore)) {
		const current = nativeTabMetadata?.[tab];
		if (!current) throw new Error(`Missing native settings tab metadata: ${tab}`);
		strictEqual(current.label, translateDictionaryText(dictionary, source.label), `${tab} tab label`);
		strictEqual(current.icon, source.icon, `${tab} tab icon`);
	}
	for (const [tab, groups] of Object.entries(nativeTabGroupValuesBefore)) {
		const current = nativeTabGroups[tab];
		if (!current) throw new Error(`Missing native settings tab groups: ${tab}`);
		deepStrictEqual(current, groups.map(group => translateDictionaryText(dictionary, group)), `${tab} group labels`);
	}
	const ui = await import(pathToFileURL(host.settingsUiPath).href) as SettingsUiModule;
	const expectedOverrideDescription = `${dictionary[loopGuardSourceDescription] ?? loopGuardSourceDescription} ${renderDictionaryTemplate(dictionary, overrideEnvNoteTemplate, { envName: overrideEnvName })}`;
	const expectedFallbackDescription = `${dictionary[searchEndpointSourceDescription] ?? searchEndpointSourceDescription} ${renderDictionaryTemplate(dictionary, fallbackEnvNoteTemplate, { envName: fallbackEnvName })}`;
	let after: SettingsSurfaceHost | undefined;
	for (const preset of ["ascii", "unicode", "nerd"] as const) {
		theme.initThemeSync(preset);
		// Use the selected host API for each initialized theme's key labels.
		const descriptionCaptures: Record<string, string> = keyHints ? {
			escape: keyHints.formatKeyHint("escape"),
			shift: keyHints.formatKeyHint("shift"),
			ctrlC: keyHints.formatKeyHint("ctrl+c"),
			ctrlD: keyHints.formatKeyHint("ctrl+d"),
			upDown: keyHints.formatKeyHints(["up", "down"]),
			tab: keyHints.formatKeyHint("tab"),
			right: keyHints.formatKeyHint("right"),
		} : {};
		const surface = ui.createSettingsHost();
		ok(surface.entries.length > 0, "the real initialized settings host must produce entries");
		for (const description of rawSettingDescriptions) {
			// These fixture settings are asserted through the real environment-note composition below.
			if (description.path === loopGuard.id || description.path === searchEndpoint.id) continue;
			const entry = surface.entries.find(candidate => candidate.path === description.path);
			if (!entry || typeof entry.ui?.description !== "string") throw new Error(`Missing real settings description: ${description.path}`);
			const templateKeys: string | readonly string[] | undefined = getterDescriptionTemplateKeys[description.path];
			strictEqual(
				entry.ui.description,
				translatedSettingDescription(description, templateKeys, descriptionCaptures, dictionary),
				`${preset} ${description.path} description`,
			);
		}
		const overrideEntry: SettingsSurfaceEntry | undefined = surface.entries.find(entry => entry.path === loopGuard.id);
		const fallbackEntry: SettingsSurfaceEntry | undefined = surface.entries.find(entry => entry.path === searchEndpoint.id);
		strictEqual(overrideEntry?.ui?.description, expectedOverrideDescription, `${preset} override env note`);
		strictEqual(fallbackEntry?.ui?.description, expectedFallbackDescription, `${preset} fallback env note`);
		ok(overrideEntry?.ui?.description?.includes(`$${overrideEnvName}`), `${preset} override env name must keep its dollar prefix`);
		ok(fallbackEntry?.ui?.description?.includes(`$${fallbackEnvName}`), `${preset} fallback env name must keep its dollar prefix`);
		if (preset === "unicode") after = surface;
	}
	if (!after) throw new Error("Unicode settings surface was not captured");
	strictEqual(after.entries.find(entry => entry.path === dark.id)?.ui?.label, "深色主题");
	assertTranslatedSettingsMetadata(after, rawSettingDisplayMetadata, dictionary);
	strictEqual(tuiGoal.description, goalDescription, "TUI autocomplete localization must not mutate canonical builtin metadata");
	strictEqual(internalGoal.description, goalDescription, "ACP/RPC canonical builtin metadata remains English");
	strictEqual(tuiGoal.subcommands?.find(command => command.name === "set")?.description, goalSetDescription);
	strictEqual(internalGoal.subcommands?.find(command => command.name === "set")?.description, goalSetDescription);
	strictEqual(loopGuard.envName, overrideEnvName);
	strictEqual(searchEndpoint.envName, fallbackEnvName);
	strictEqual(loopGuard.envValue(), false);
	strictEqual(searchEndpoint.envValue(), fallbackEnvValue);
	strictEqual(after.get(loopGuard.id), loopGuard.default, "the env override must not change the settings layer value");
	strictEqual(after.get(searchEndpoint.id), searchEndpoint.default, "the env fallback must not change the settings layer value");
	strictEqual(process.env[overrideEnvName], overrideEnvValue);
	strictEqual(process.env[fallbackEnvName], fallbackEnvValue);

	const autocompletePath = Bun.resolveSync(currentUi
		? "@oh-my-pi/pi-coding-agent/autocomplete/autocomplete"
		: "@oh-my-pi/pi-tui/autocomplete", host.packageDir);
	const autocomplete = (await import(pathToFileURL(autocompletePath).href)) as CombinedAutocompleteApi;
	const tuiCommands = [...slashRegistry.BUILTIN_SLASH_COMMANDS];
	const baseProvider = new autocomplete.CombinedAutocompleteProvider(tuiCommands, root);
	const translatedProvider = requireAutocompleteProvider(
		installedExtension.wrapSlashCommandAutocomplete(baseProvider, slashRegistry.BUILTIN_SLASH_COMMAND_DEFS, dictionary),
	);
	const baseSettingsRows = await baseProvider.getSuggestions(["/settings"], 0, "/settings".length);
	const settingsRows = await translatedProvider.getSuggestions(["/settings"], 0, "/settings".length);
	if (!baseSettingsRows || !settingsRows) throw new Error("the actual host provider must return /settings rows");
	assertSameSlashSelection(baseSettingsRows, settingsRows);
	const settingsRow = settingsRows.items.find(item => item.value === "settings");
	ok(settingsRow, "real slash autocomplete must retain the /settings selection value");
	strictEqual(settingsRow.description, dictionary["Open settings menu"]);

	const goalInput = "/goal s";
	const baseGoalRows = await baseProvider.getSuggestions([goalInput], 0, goalInput.length);
	const goalRows = await translatedProvider.getSuggestions([goalInput], 0, goalInput.length);
	if (!baseGoalRows || !goalRows) throw new Error("the actual host provider must return /goal argument rows");
	assertSameSlashSelection(baseGoalRows, goalRows);
	const setRow = goalRows.items.find(item => item.value === "set ");
	ok(setRow, "real /goal argument autocomplete must retain the canonical set value and acceptance space");
	strictEqual(setRow.description, dictionary[goalSetDescription]);

	const baseSet = baseProvider.trySyncSlashCompletion("/set");
	const translatedSet = translatedProvider.trySyncSlashCompletion("/set");
	if (!baseSet || !translatedSet) throw new Error("the actual host provider must return synchronous /set candidates");
	assertSameSlashSelection(baseSet, translatedSet);
	strictEqual(translatedSet.items.find(item => item.value === "settings")?.description, dictionary["Open settings menu"]);
	const baseAlias = baseProvider.trySyncSlashCompletion("/models");
	const translatedAlias = translatedProvider.trySyncSlashCompletion("/models");
	if (!baseAlias || !translatedAlias) throw new Error("the actual host provider must retain the /models alias");
	assertSameSlashSelection(baseAlias, translatedAlias);
	strictEqual(translatedAlias.items.find(item => item.value === "models")?.description, dictionary["Switch model for this session"]);

	const slashLoader = (await import(pathToFileURL(Bun.resolveSync("@oh-my-pi/pi-coding-agent/extensibility/slash-commands", host.packageDir)).href)) as HostSlashCommandLoader;
	const fileCommands = await slashLoader.loadSlashCommands({
		cwd: root,
		extensionRoots: { explicit: [], mode: "explicit-only", configured: [], configuredLevel: "user" },
	});
	const init = fileCommands.find(command => command.name === "init" && command.source === "bundled");
	ok(init, "real host slash loader must expose its bundled /init command");
	// Match the host loader's descriptor split, while retaining the legacy bundled export.
	const annotateModulePath = existsSync(join(host.packageDir, "src/extensibility/custom-commands/bundled/annotate/command.ts"))
		? "@oh-my-pi/pi-coding-agent/extensibility/custom-commands/bundled/annotate/command"
		: "@oh-my-pi/pi-coding-agent/extensibility/custom-commands/bundled/annotate";
	const [greenModule, reviewModule, annotateModule] = (await Promise.all([
		import(pathToFileURL(Bun.resolveSync("@oh-my-pi/pi-coding-agent/extensibility/custom-commands/bundled/ci-green", host.packageDir)).href),
		import(pathToFileURL(Bun.resolveSync("@oh-my-pi/pi-coding-agent/extensibility/custom-commands/bundled/review", host.packageDir)).href),
		import(pathToFileURL(Bun.resolveSync(annotateModulePath, host.packageDir)).href),
	])) as [HostCustomCommandModule, HostCustomCommandModule, HostCustomCommandModule];
	const fixedCommands: TuiBuiltinCommand[] = [
		...[greenModule.GreenCommand, reviewModule.ReviewCommand, annotateModule.AnnotateCommand].map(Command => {
			const command = new Command({ cwd: root });
			return {
				name: command.name,
				description: `${command.description} (bundled)`,
				iconName: "prompt",
				getArgumentCompletions: command.getArgumentCompletions
					? (prefix: string) => command.getArgumentCompletions?.(prefix, root) ?? null
					: undefined,
			};
		}),
		{ name: init.name, description: init.description, iconName: "prompt", argumentHint: init.argumentHint },
	];
	const fixedBaseProvider = new autocomplete.CombinedAutocompleteProvider([...tuiCommands, ...fixedCommands], root);
	const fixedTranslatedProvider = requireAutocompleteProvider(
		installedExtension.wrapSlashCommandAutocomplete(fixedBaseProvider, slashRegistry.BUILTIN_SLASH_COMMAND_DEFS, dictionary),
	);
	const baseInitRows = await fixedBaseProvider.getSuggestions(["/Generate"], 0, "/Generate".length);
	const initRows = await fixedTranslatedProvider.getSuggestions(["/Generate"], 0, "/Generate".length);
	if (!baseInitRows || !initRows) throw new Error("real /Generate autocomplete must return its bundled /init row");
	assertSameSlashSelection(baseInitRows, initRows);
	strictEqual(baseInitRows.items.find(item => item.value === "init")?.description, "Generate AGENTS.md for current codebase");
	strictEqual(initRows.items.find(item => item.value === "init")?.description, dictionary["Generate AGENTS.md for current codebase"]);
	const annotateInput = "/annotate ";
	const baseAnnotateRows = await fixedBaseProvider.getSuggestions([annotateInput], 0, annotateInput.length);
	const annotateRows = await fixedTranslatedProvider.getSuggestions([annotateInput], 0, annotateInput.length);
	if (!baseAnnotateRows || !annotateRows) throw new Error("real /annotate autocomplete must return argument rows");
	assertSameSlashSelection(baseAnnotateRows, annotateRows);
	strictEqual(annotateRows.items.find(item => item.value === "last ")?.description, dictionary["Annotate the latest assistant reply"]);
	strictEqual(annotateRows.items.find(item => item.value === "session ")?.description, dictionary["Annotate a message or code block from this session"]);

	// Drive the installed extension's session-start provider factory into the real host autocomplete provider.
	const sessionStartHandlers: Array<(event: unknown, context: unknown) => void> = [];
	const sessionShutdownHandlers: Array<(event: unknown, context: unknown) => void> = [];
	const notifications: Array<{ message: string; type?: "info" | "warning" | "error" }> = [];
	let commandMetadata: unknown = [{ name: "goal", description: goalDescription, source: "prompt", location: "project" }];
	const extensionApi = {
		getCommands() {
			return commandMetadata;
		},
		on(event: string, handler: (event: unknown, context: unknown) => void) {
			if (event === "session_start") sessionStartHandlers.push(handler);
			if (event === "session_shutdown") sessionShutdownHandlers.push(handler);
		},
	};
	await installedExtension.default(extensionApi);
	if (sessionStartHandlers.length < 2) throw new Error("The installed extension did not register its diagnostic and slash session_start callbacks");
	let registeredFactory: ((current: unknown) => unknown) | undefined;
	const factoryUi = {
		addAutocompleteProvider(factory: (current: unknown) => unknown) {
			registeredFactory = factory;
		},
		notify(message: string, type?: "info" | "warning" | "error") {
			notifications.push({ message, type });
		},
	};
	const uiContext = { hasUI: true, ui: factoryUi };
	for (const handler of sessionStartHandlers) handler({}, uiContext);
	if (!registeredFactory) throw new Error("The session_start callback did not register an autocomplete factory");
	strictEqual(notifications.length, 0, "normal startup and lazy registration should not notify about success");
	const registeredBase = new autocomplete.CombinedAutocompleteProvider(tuiCommands, root);
	const registeredWrapped = requireAutocompleteProvider(registeredFactory(registeredBase));
	const baseRegisteredSet = registeredBase.trySyncSlashCompletion("/set");
	const registeredSet = registeredWrapped.trySyncSlashCompletion("/set");
	if (!baseRegisteredSet || !registeredSet) throw new Error("The installed lazy provider must surface /settings candidates");
	assertSameSlashSelection(baseRegisteredSet, registeredSet);
	const registeredSettings = registeredSet.items.find(item => item.value === "settings");
	ok(registeredSettings, "the installed lazy provider must retain the /settings selection");
	strictEqual(registeredSettings.description, dictionary["Open settings menu"]);
	const appliedSettings = registeredWrapped.applyCompletion(
		["/set"],
		0,
		"/set".length,
		registeredSettings,
		registeredSet.prefix,
	);
	deepStrictEqual(appliedSettings.lines, ["/settings "], "the translated display row must keep the host selection identity");
	const collisionRows = registeredWrapped.trySyncSlashCompletion("/goal");
	ok(collisionRows, "the registered autocomplete factory must preserve the /goal command");
	strictEqual(collisionRows.items.find(item => item.value === "goal")?.description, goalDescription);
	const directRows = translatedProvider.trySyncSlashCompletion("/goal");
	ok(directRows, "the public wrapper must return the /goal row without source exclusions");
	strictEqual(directRows.items.find(item => item.value === "goal")?.description, dictionary[goalDescription]);
	commandMetadata = null;
	strictEqual(registeredFactory(registeredBase), registeredBase, "a failed host metadata lookup must leave the provider usable");
	strictEqual(notifications.length, 1, "a provider-factory validation failure must reach the host notification surface");
	strictEqual(notifications[0]?.type, "error");
	ok(notifications[0]?.message.includes("Extension getCommands metadata is unavailable"));
	for (const handler of sessionShutdownHandlers) handler({}, uiContext);
	deepStrictEqual(readLogicalSettingsSnapshot(settings), logicalBefore);
	for (const [tab, array] of Object.entries(groupArrays)) strictEqual(defs.TAB_GROUPS[tab], array);
	const themeIndex = appearanceGroupsBefore.indexOf("Theme");
	if (themeIndex >= 0) strictEqual(defs.TAB_GROUPS.appearance[themeIndex], "主题");
	const repeatedLoad = await loader.loadExtensions([extensionPath], root);
	deepStrictEqual(repeatedLoad.errors, []);
	strictEqual(ui.createSettingsHost().entries.find(entry => entry.path === dark.id)?.ui?.label, "深色主题");
	theme.initThemeSync("unicode");

	let rendered: string;
	let componentName: string;
	if (currentUi) {
		rendered = await renderCurrentSettingsSurface(host, after, settingTabIdsBefore, dictionary);
		componentName = "SettingsWindow";
	} else {
		const selector = await import(pathToFileURL(Bun.resolveSync("@oh-my-pi/pi-tui/overlays/settings-selector", host.packageDir)).href);
		// The appearance tab never touches plugin managers; unexpected plugin access must fail.
		const plugins = new Proxy({}, { get() { throw new Error("Unexpected plugin manager access in appearance render"); } });
		const component = new selector.SettingsSelectorComponent({ settings: after, plugins, availableThinkingLevels: [], thinkingLevel: undefined, availableThemes: ["dark"], providers: [] }, {
			onChange() { throw new Error("Rendering must not change stored settings"); },
			onCancel() {},
		});
		rendered = component.render(160).map((line: string) => Bun.stripANSI(line)).join("\n");
		if (nativeTabLeadsBefore) {
			const describeContext = {
				cols: 160,
				reduceMotion: false,
				dark: false,
				supports: (kind: string) => kind === "prefs",
				feature: () => false,
			};
			for (let index = 0; index < settingTabIdsBefore.length; index++) {
				if (index > 0) component.handleInput(String.fromCharCode(27) + "[C");
				const described = component.describe(describeContext) as {
					k: string;
					p?: { page?: string; lead?: string; pages?: readonly { id: string }[] };
				};
				if (described.k !== "prefs" || !described.p) throw new Error("The native SettingsSelector must describe a prefs page");
				const tabId = settingTabIdsBefore[index];
				if (tabId === undefined) throw new Error("The native settings tab list changed while describing leads");
				const sourceLead: string | undefined = nativeTabLeadsBefore[tabId];
				if (typeof sourceLead !== "string") throw new Error(`Missing selected-host settings lead: ${tabId}`);
				const translatedLead: string | undefined = dictionary[sourceLead];
				if (typeof translatedLead !== "string" || translatedLead.length === 0 || translatedLead === sourceLead) {
					throw new Error(`Missing settings lead translation: ${tabId}`);
				}
				strictEqual(described.p.page, tabId, `${tabId} must retain its native page ID`);
				strictEqual(described.p.lead, translatedLead, `${tabId} native prefs lead`);
				deepStrictEqual(
					described.p.pages?.slice(0, settingTabIdsBefore.length).map(page => page.id),
					settingTabIdsBefore,
					"native prefs page IDs must remain unchanged",
				);
			}
		}
		componentName = "SettingsSelectorComponent";
	}
	writeFileSync(join(root, "settings-render.txt"), rendered);
	ok(rendered.includes("外观"), "real tab bar must contain translated Appearance");
	ok(rendered.includes("深色主题"), "real settings list must contain translated Dark Theme");
	console.log(JSON.stringify({
		entries: after.entries.length,
		loader: true,
		component: componentName,
		label: "深色主题",
		slash: {
			registered: true,
			description: registeredSettings.description,
			accepted: appliedSettings.lines[0],
			errorNotification: notifications[0]?.type === "error",
		},
	}));
} finally {
	settingsModule.resetSettingsForTest();
}
