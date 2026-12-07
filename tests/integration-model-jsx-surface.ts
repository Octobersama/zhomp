import { deepStrictEqual, ok, strictEqual } from "node:assert";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { LaunchConfig } from "../runtime/host";

type Props = Readonly<Record<string, unknown>>;
interface Node {
	kind: string;
	props(): Props;
	children(): readonly Node[];
	handlers: {
		onKey?(key: { id: string; text?: string; kind: "press"; raw: string }): unknown;
		onAction?(act: string, event: { type: "action"; key: string; act: string; value?: string; mods: string[] }): unknown;
		onSelect?(id: string): unknown;
		onActivate?(id: string): unknown;
	};
}
interface Model {
	id: string;
	name: string;
	provider: string;
	[key: string]: unknown;
}
interface Browser {
	view(): { empty: string };
	selected(): { model: Model; id: string; provider: string; selector: string } | undefined;
}
interface Hub {
	browser: Browser;
	strip: { kind: string; purpose?: string; field?: { text: string }; chips?: readonly { label: string; action: string; role?: string; scope?: string }[] } | null;
	refreshAfterExternalMutation(): void;
}
interface Action { id: string; label: string; keys?: readonly string[] }
interface Item { id: string; label: string; detail?: string; facts?: Record<string, string> }
interface Scope { id: string; label: string; group?: string; disabled?: string; count?: number }
interface Snapshot { kind: string; props: Props; children: Snapshot[] }
interface Discovery {
	optional: boolean;
	status: "idle" | "ok" | "empty" | "cached" | "unavailable" | "unauthenticated";
	fetchedAt?: number;
	error?: string;
}
interface ProbeOptions {
	launch: LaunchConfig;
	probeRoot: string;
	mode: "ordinary" | "translated" | "hostile";
	dictionary: Readonly<Record<string, string>>;
}

function snapshot(node: Node): Snapshot {
	const { term: _term, ...props } = node.props();
	return { kind: node.kind, props, children: node.children().map(snapshot) };
}

function textOf(value: unknown): string {
	if (typeof value === "string") return value;
	if (Array.isArray(value)) return value.map(textOf).join("");
	if (value !== null && typeof value === "object" && "t" in value) return textOf(value.t);
	return "";
}

function stripText(node: Node): string {
	const strip = node.props().strip;
	ok(strip !== null && typeof strip === "object" && "label" in strip, "the actual picker must expose its strip label");
	return textOf(strip.label);
}

function descendants(node: Node): Node[] {
	return [node, ...node.children().flatMap(descendants)];
}

/** Consume the actual 19.2+ JSX tree and registered terminal painter, without a driver or CLI. */
export async function verifyModelJsxSurface({ launch, probeRoot, mode, dictionary }: ProbeOptions): Promise<void> {
	// The installed host selects these module paths at runtime; static imports could load another package copy.
	async function hostModule<T>(specifier: string): Promise<T> {
		return await import(pathToFileURL(Bun.resolveSync(specifier, launch.host.packageDir)).href) as T;
	}
	async function localModule<T>(path: string): Promise<T> {
		return await import(pathToFileURL(path).href) as T;
	}
	const settings = await hostModule<{
		Settings: { init(options: Props): Promise<void> };
		resetSettingsForTest(): void;
	}>("@oh-my-pi/pi-coding-agent/config/settings");
	await settings.Settings.init({ cwd: probeRoot, agentDir: probeRoot, inMemory: true, readOnly: true });
	const disposers: (() => void)[] = [];
	try {
		const loader = await hostModule<{ loadExtensions(paths: string[], cwd: string): Promise<{ errors: unknown[]; extensions: unknown[] }> }>(
			"@oh-my-pi/pi-coding-agent/extensibility/extensions/loader",
		);
		const loaded = await loader.loadExtensions([launch.extensionPath], probeRoot);
		deepStrictEqual(loaded.errors, [], "the installed extension must load without host errors");
		strictEqual(loaded.extensions.length, 1);
		const tui = await hostModule<{ createRoot<T>(fn: (dispose: () => void) => T): T }>("@oh-my-pi/pi-tui");
		const component = await localModule<{ ModelHub(props: Props): Node }>(launch.host.modelHubPath);
		const browserModule = await localModule<{ ModelBrowser(props: { browser: Browser }): Node }>(join(dirname(launch.host.modelHubPath), "model-browser.tsx"));
		const browserState = await localModule<{ ModelBrowserState: new (source: unknown) => Browser }>(join(dirname(launch.host.modelHubPath), "model-browser-state.ts"));
		const stateModule = await localModule<{ NAME_INPUT_HINT?: string }>(join(dirname(launch.host.modelHubPath), "model-hub-state.ts"));
		const paintModule = await hostModule<{
			painterFor(node: Node): ((node: Node, context: Props) => { rows: readonly string[] }) | undefined;
		}>("@oh-my-pi/pi-tui/term/paint");
		const themeModule = await hostModule<{ currentTheme(): unknown }>("@oh-my-pi/pi-tui/theme/runtime");
		const widthModule = await hostModule<{ visibleWidth(text: string): number }>("@oh-my-pi/pi-tui/text/width");
		const catalog = await hostModule<{ buildModel(spec: Props): Model }>("@oh-my-pi/pi-catalog/build");
		const oauth = await hostModule<{ getOAuthProviders(): readonly { id: string }[] }>("@oh-my-pi/pi-ai/oauth");
		const providerMetadata = await hostModule<{ providerEntry(id: string): { envVars?: readonly string[] } | undefined }>("@oh-my-pi/pi-catalog/compat/providers");
		const model = catalog.buildModel({
			id: "Roles", name: "Thinking", provider: "Models", api: "ollama-chat",
			baseUrl: "http://display-only.invalid", reasoning: true, input: ["text"],
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 4096, maxTokens: 1024,
		});
		const roleInfo: Record<string, { tag?: string; name: string; color: string; section: "chat" | "kind"; accepts(model: Model): boolean }> = {
			default: { tag: "DEFAULT", name: "Default", color: "muted", section: "chat", accepts: () => true },
			smol: { tag: "SMOL", name: "Fast", color: "muted", section: "chat", accepts: () => true },
			image: { tag: "IMAGE", name: "Image generation", color: "muted", section: "kind", accepts: () => false },
			"my-custom-name": { name: "Default", color: "muted", section: "chat", accepts: () => true },
			"my-custom-tag": { tag: "Roles", name: "Private Label", color: "muted", section: "chat", accepts: () => true },
		};
		const rolesBefore = JSON.stringify(roleInfo);
		const source = {
			revision: 0, defaultThinkingLevel: "inherit", modelProviderOrder: ["Models"],
			knownRoleIds: Object.keys(roleInfo), mruOrder: [] as string[], modelPerf: new Map(),
			disabledProviders: [] as string[], fallbackChains: {} as Record<string, string[]>,
			modelRoleStorage: "global", cycleOrder: ["default", "smol"],
			getModelPresets() { return { names: ["custom", "Roles"], active: "custom" }; },
			getRoleInfo(role: string) { const info = roleInfo[role]; if (!info) throw new Error(`Unknown fixture role ${role}`); return info; },
			getModelRole(role: string) { return role === "default" ? "Models/Roles" : undefined; },
			getProjectModelRole() { return undefined; },
			getGlobalModelRole(role: string) { return this.getModelRole(role); },
			getModelRoleSource(role: string) { return role === "default" ? "global" : "default"; },
			defaultRoleChain() { return []; },
			resolveRoleValue(value: string | undefined) { return { model: value === "Models/Roles" ? model : undefined, explicitThinkingLevel: false }; },
		};
		let configWrites = 0;
		let refreshCalls = 0;
		let loginRequests = 0;
		let cancelled = 0;
		const assignments: { role: string; selector: string; provider: string; modelId: string }[] = [];
		const presetSwitches: string[] = [];
		const compactionInputs: { input: string; confirmed: boolean }[] = [];
		const callbacks = {
			onAssign(chosen: Model, role: string, _level: unknown, selector: string) {
				assignments.push({ role, selector, provider: chosen.provider, modelId: chosen.id });
			},
			onUnassign() { configWrites++; }, onFallbackChainChange() { configWrites++; },
			onLoginRequest() { loginRequests++; }, onSavePreset() { configWrites++; },
			onSwitchPreset(name: string) { presetSwitches.push(name); }, onCycleOrderChange() { configWrites++; },
			onCompactionPointChange(_model: Model, input: string, confirmed: boolean) {
				compactionInputs.push({ input, confirmed });
				if (!confirmed) return { kind: "confirm", message: "Fixture confirmation stays literal" };
				return undefined;
			},
			onCancel() { cancelled++; },
		};
		function registry(available: readonly Model[] = [model], providers: readonly string[] = ["Models"], discovery = new Map<string, Discovery>()) {
			const catalogModels = providers.map(provider => provider === "Models" ? model : catalog.buildModel({
				id: "Roles", name: "Thinking", provider, api: "ollama-chat",
				baseUrl: "http://display-only.invalid", reasoning: false, input: ["text"],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 4096, maxTokens: 1024,
			}));
			return {
				authStorage: {
					keys: { source(id: string) { return id === "Models" ? { source: "fixture" } : undefined; } },
					credentials: { list() { return []; } },
				},
				getError() { return undefined; }, getAvailable() { return [...available]; }, getAll() { return catalogModels; },
				getDiscoverableProviders() { return [...providers]; },
				getProviderDiscoveryState(id: string) { return discovery.get(id); },
				find(provider: string, id: string) { return provider === model.provider && id === model.id ? model : undefined; },
				async refreshIfStale() { refreshCalls++; return false; },
				async refreshProvider() { refreshCalls++; },
			};
		}
		function mount(options: { available?: readonly Model[]; providers?: readonly string[]; discovery?: Map<string, Discovery>; scoped?: boolean } = {}) {
			let hub: Hub | undefined;
			const node = tui.createRoot(dispose => {
				disposers.push(dispose);
				return component.ModelHub({
					source, registry: registry(options.available, options.providers, options.discovery),
					scopedModels: options.scoped === false ? [] : [{ model }], callbacks,
					options: { currentSelector: "Models/Roles" }, terminalRows: () => 48,
					onState(state: Hub) { hub = state; },
				});
			});
			ok(hub, "the actual component must expose its live state");
			strictEqual(node.kind, "picker");
			return { node, hub };
		}
		function label(key: string, values: Readonly<Record<string, string>> = {}): string {
			let text = mode === "ordinary" ? key : dictionary[key];
			ok(text && (mode === "ordinary" || text !== key), `Missing ModelHub translation: ${key}`);
			for (const [name, value] of Object.entries(values)) text = text.replaceAll(`{${name}}`, () => value);
			return text;
		}
		function action(node: Node, act: string, value?: string): void {
			ok(node.handlers.onAction, "actual picker action handler must exist");
			node.handlers.onAction(act, { type: "action", key: "picker", act, value, mods: [] });
		}
		function key(node: Node, id: string, text?: string): void {
			ok(node.handlers.onKey, "actual picker key handler must exist");
			node.handlers.onKey({ id, text, kind: "press", raw: text ?? "" });
		}
		function paint(node: Node, width: number): readonly string[] {
			const painter = paintModule.painterFor(node);
			ok(painter, "the ModelHub must register its real terminal painter");
			const rows = painter(node, { width, height: 48, theme: themeModule.currentTheme(), now: () => 0 }).rows;
			for (const line of rows) ok(widthModule.visibleWidth(line) <= width, `ModelHub row exceeds ${width} columns`);
			return rows;
		}
		function assertActions(node: Node, expected: Readonly<Record<string, string>>): void {
			const actual = node.props().actions as readonly Action[];
			for (const [id, caption] of Object.entries(expected)) strictEqual(actual.find(item => item.id === id)?.label, label(caption), id);
		}
		const { node, hub } = mount();
		const initial = node.props();
		strictEqual(initial.title, label("Models"));
		strictEqual(initial.placeholder, label("Search models…"));
		strictEqual(initial.noun, label("models"));
		deepStrictEqual(initial.current, ["Models/Roles"]);
		const scopes = initial.scopes as readonly Scope[];
		strictEqual(scopes.find(scope => scope.id === "roles")?.label, label("Roles"));
		strictEqual(scopes.find(scope => scope.id === "all")?.label, label("All models"));
		strictEqual(scopes.find(scope => scope.id === "provider:Models")?.label, "Models");
		const initialItems = initial.items as readonly Item[];
		strictEqual(initialItems.find(item => item.id === "Models/Roles")?.id, "Models/Roles");
		const kindLabels: Readonly<Record<string, string>> = {
			all: "All", chat: "Chat", tiny: "Tiny", image: "Image", tts: "TTS", stt: "STT",
			search: "Search", judge: "Judge", embedding: "Embedding", rerank: "Rerank", video: "Video",
		};
		for (const tab of initial.tabs as readonly { id: string; label: string }[]) {
			const caption = kindLabels[tab.id];
			ok(caption, `unknown kind tab ${tab.id}`);
			strictEqual(tab.label, caption === "TTS" || caption === "STT" ? caption : label(caption), `kind label ${tab.id}`);
		}
		assertActions(node, { assign: "Assign role", close: "Close" });
		const initialTree = snapshot(node);
		const previewNodes = descendants(node);
		ok(previewNodes.some(child => child.kind === "text" && child.props().text === "Thinking"), "model name is data");
		ok(previewNodes.some(child => child.kind === "section" && child.props().head === "Roles"), "shared preview heading stays English");
		ok(JSON.stringify(initialTree).includes('"t":"Context"'), "shared model preview facts stay English");
		for (const width of [80, 160]) {
			const rows = paint(node, width);
			ok(Bun.stripANSI(rows.join("\n")).includes(label("Models").slice(0, 6)), "terminal title consumes the translated style module");
		}
		action(node, "scope", "roles");
		strictEqual(node.props().scope, "roles");
		strictEqual(node.props().selected, "role:default");
		const roleTabs = node.props().tabs as readonly { id: string; label: string }[];
		deepStrictEqual(roleTabs.map(tab => [tab.id, tab.label]), [
			["all", label("All")], ["chat", label("Chat")], ["kind", label("Kinds")],
		]);
		const roleRows = node.props().items as readonly Item[];
		strictEqual(roleRows.find(item => item.id === "role:smol")?.label, "SMOL");
		strictEqual(roleRows.find(item => item.id === "role:my-custom-name")?.label, "Default");
		strictEqual(roleRows.find(item => item.id === "role:my-custom-tag")?.label, "Roles");
		strictEqual(roleRows.find(item => item.id === "newRole")?.label, label("New role…"));
		strictEqual(roleRows.find(item => item.id === "newFallback")?.label, label("New fallback chain…"));
		ok(textOf(node.props().subtitle).includes("custom"), "preset names remain data");
		assertActions(node, { "roles:pick": "Pick model", "roles:compaction": "Compaction limit", "roles:save": "Save preset", "roles:nextPreset": "Next preset" });
		key(node, "right");
		key(node, "down");
		strictEqual(node.props().selected, "role:smol", "real key input changes reactive selection but not role IDs");
		ok(JSON.stringify(snapshot(node)).includes(label("Not assigned; no available model fits this role.")));
		for (const width of [80, 160]) {
			const rows = Bun.stripANSI(paint(node, width).join("\n"));
			ok(rows.includes(label("Roles:")), "terminal role caption is translated");
			ok(rows.includes("SMOL"));
		}
		action(node, "roles:new");
		ok(stripText(node).includes(label("New role name ")));
		assertActions(node, { roleName: "Create role", close: "Cancel" });
		if (stateModule.NAME_INPUT_HINT !== undefined) {
			strictEqual(stateModule.NAME_INPUT_HINT, label("letters, digits, - and _"));
			ok(stripText(node).includes(label("letters, digits, - and _")));
			const invalidNames: readonly { input: string; message: string; values?: Readonly<Record<string, string>> }[] = [
				{ input: "", message: "Enter a name" },
				{ input: "default", message: 'Role "{name}" already exists', values: { name: "default" } },
				{ input: "two words", message: "No spaces: use - or _ between words" },
				{ input: "9model", message: "Start with a letter" },
				{ input: "model@", message: "Use only {hint}", values: { hint: label("letters, digits, - and _") } },
			];
			for (const invalid of invalidNames) {
				action(node, "cancel");
				action(node, "roles:new");
				for (const character of invalid.input) key(node, character, character);
				action(node, "roleName");
				strictEqual(hub.strip?.purpose, "role", "invalid names must not leave the field or create a role");
				ok(stripText(node).includes(label(invalid.message, invalid.values)));
			}
		}
		action(node, "cancel");
		action(node, "roles:save");
		ok(stripText(node).includes(label("Preset name ")));
		assertActions(node, { presetName: "Save preset", close: "Cancel" });
		action(node, "cancel");
		action(node, "roles:nextPreset");
		await Promise.resolve();
		deepStrictEqual(presetSwitches, ["Roles"], "preset names must reach callbacks unchanged");
		ok(node.handlers.onSelect, "actual picker selection handler must exist");
		node.handlers.onSelect("role:default");
		action(node, "roles:thinking");
		assertActions(node, { stripApply: "Apply", close: "Keep" });
		ok(stripText(node).includes(label("Thinking for ")));
		action(node, "cancel");
		action(node, "roles:compaction");
		strictEqual(hub.strip?.purpose, "compaction");
		assertActions(node, { compactionPoint: "Set compaction point", close: "Cancel" });
		ok(stripText(node).includes(label("400k base · f400k fixed · 80% · empty resets")));
		for (const digit of "80%") key(node, digit, digit);
		action(node, "compactionPoint");
		assertActions(node, { compactionPoint: "Accept compaction point" });
		ok(stripText(node).includes("Fixture confirmation stays literal"));
		action(node, "compactionPoint");
		deepStrictEqual(compactionInputs, [{ input: "80%", confirmed: false }, { input: "80%", confirmed: true }]);
		action(node, "roles:pick");
		assertActions(node, { assign: "Assign", close: "Cancel" });
		action(node, "assign");
		deepStrictEqual(assignments, [{ role: "default", selector: "Models/Roles", provider: "Models", modelId: "Roles" }]);
		action(node, "cancel");
		action(node, "scope", "roles");
		ok(node.handlers.onActivate, "actual picker activation handler must exist");
		node.handlers.onActivate("newFallback");
		assertActions(node, { assign: "Pick protected model" });
		action(node, "assign");
		ok(stripText(node).includes(label("New fallback chain")), "localized chip prefixes must not break the fallback-key strip");
		ok(hub.strip?.chips?.some(chip => chip.label === label("for {target}", { target: "Models/Roles" })));
		action(node, "cancel");
		action(node, "scope", "all");
		action(node, "assign");
		ok(hub.strip?.chips?.some(chip => chip.label === label("fallbacks:{target}", { target: "Roles" })));
		action(node, "cancel");
		source.modelRoleStorage = "project";
		const projectScope = mount();
		action(projectScope.node, "assign");
		for (const scope of ["project", "global"]) {
			const chip = projectScope.hub.strip?.chips?.find(item => item.role === "default" && item.scope === scope);
			ok(chip, `the original ${scope} role scope must remain selectable`);
			strictEqual(chip.label, `${label(scope)} default`);
		}
		action(projectScope.node, "cancel");
		source.modelRoleStorage = "global";
		const oauthId = oauth.getOAuthProviders()[0]?.id;
		ok(oauthId, "host must provide an OAuth fixture");
		const oauthIds = new Set(oauth.getOAuthProviders().map(provider => provider.id));
		const envId = ["openrouter", "openai", "google", "anthropic"].find(id => !oauthIds.has(id) && (providerMetadata.providerEntry(id)?.envVars?.length ?? 0) > 0);
		ok(envId, "host must provide an API-key fixture");
		const locked = mount({ providers: ["Models", oauthId, envId], scoped: false });
		const lockedScopes = locked.node.props().scopes as readonly Scope[];
		strictEqual(lockedScopes.find(scope => scope.id === `provider:${oauthId}`)?.disabled, label("Sign in with /login"));
		const envVars = providerMetadata.providerEntry(envId)?.envVars ?? [];
		strictEqual(lockedScopes.find(scope => scope.id === `provider:${envId}`)?.disabled, label("Set {envVars} to sign in", { envVars: envVars.join(label(" or ")) }));
		action(locked.node, "scope", `provider:${oauthId}`);
		assertActions(locked.node, { login: "Log in", close: "Close" });
		ok(textOf(locked.node.props().empty).includes(label("{provider} has no credentials configured", { provider: oauthId })));
		action(locked.node, "login");
		strictEqual(loginRequests, 1);
		const discovery = new Map<string, Discovery>([["Models", { optional: false, status: "cached", fetchedAt: Date.now() - 120_000 }]]);
		const provider = mount({ available: [], discovery, scoped: false });
		action(provider.node, "scope", "provider:Models");
		ok(textOf(provider.node.props().empty).includes(label("Using cached model list from {age}. Live refresh is still pending.", { age: label("{count}m ago", { count: "2" }) })));
		discovery.set("Models", { optional: false, status: "unavailable", error: "HTTP 404 from https://fixture.invalid/v1/models" });
		provider.hub.refreshAfterExternalMutation();
		strictEqual(provider.node.props().empty, label("Discovery endpoint {url} returned 404. Point baseUrl at the host that serves /models (usually .../v1).", { url: "https://fixture.invalid/v1/models" }));
		discovery.set("Models", { optional: false, status: "unavailable", error: "Fixture network text" });
		provider.hub.refreshAfterExternalMutation();
		strictEqual(provider.node.props().empty, label("Discovery failed: {error}", { error: "Fixture network text" }));
		const standalone = tui.createRoot(dispose => {
			disposers.push(dispose);
			return browserModule.ModelBrowser({ browser: new browserState.ModelBrowserState(source) });
		});
		ok(JSON.stringify(snapshot(standalone)).includes("No models available in this scope"), "shared browser empty text stays English");
		strictEqual(JSON.stringify(roleInfo), rolesBefore, "the translator must not mutate role metadata");
		strictEqual(configWrites, 0, "the probe must never persist configuration");
		strictEqual(Reflect.get(globalThis, "__zhompModelUiInjected"), undefined, "hostile dictionary strings must remain literal");
		console.log(JSON.stringify({
			mode, hostVersion: launch.host.version, component: "ModelHub", title: initial.title,
			unrelatedConsumer: "ModelBrowser remains English", roleTag: "SMOL", model: "Models/Roles",
			customRoleName: "Default", customRoleTag: "Roles", configWrites, assignment: assignments[0],
			nativeTree: true, terminalRows: true, widthCells: [80, 160], injectionSideEffect: false,
			compactionCapability: `covered@${launch.host.version}`, refreshCalls, loginRequests, cancelled,
			fixture: "actual JSX nodes and terminal painter; isolated in-memory callbacks; no driver, network, or CLI",
		}));
	} finally {
		for (const dispose of disposers.reverse()) dispose();
		settings.resetSettingsForTest();
	}
}
