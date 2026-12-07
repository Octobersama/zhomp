import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { CurrentUiFixture, CurrentUiNode, CurrentUiRender } from "./current-ui-fixtures";

type Component = (props: Record<string, unknown>) => unknown;
type Dictionary = Readonly<Record<string, string>>;

function record(value: unknown): Record<string, unknown> {
	ok(value !== null && typeof value === "object" && !Array.isArray(value));
	return value as Record<string, unknown>;
}

function picker(view: CurrentUiRender): CurrentUiNode {
	const node = view.nodes("picker")[0];
	ok(node, "the real component must expose a picker node");
	return node;
}

function items(node: CurrentUiNode): readonly Record<string, unknown>[] {
	const value = node.props().items;
	ok(Array.isArray(value));
	return value.map(record);
}

/** Small actual-node consumers for each migrated core menu family. */
export async function assertCurrentCoreSurface(
	fixture: CurrentUiFixture,
	translated: boolean,
	dictionary: Dictionary,
	hostile = false,
): Promise<string[]> {
	const families: string[] = [];
	const expected = (key: string): string => translated ? dictionary[key] ?? key : key;
	async function component(path: string, name: string): Promise<Component> {
		const exports = record(await fixture.loadModule(path));
		const value = exports[name];
		strictEqual(typeof value, "function", `${path} must export ${name}`);
		return value as Component;
	}
	async function render(path: string, name: string, props: Record<string, unknown>): Promise<CurrentUiRender> {
		const factory = await component(path, name);
		return fixture.render(() => factory(props));
	}
	async function settingsReplacement(ids: readonly string[]): Promise<void> {
		const all = record(await fixture.loadModule("src/config/all-settings.ts"));
		const orderedSettings = all.orderedSettings as () => readonly Record<string, unknown>[];
		for (const id of ids) {
			const setting = orderedSettings().find(item => item.id === id);
			ok(setting, `Removed picker must retain its setting: ${id}`);
			const ui = record(setting.ui);
			if (id === "steeringMode" || id === "followUpMode") {
				deepStrictEqual(record(setting.definition).values, ["all", "one-at-a-time"]);
				strictEqual(ui.label, expected(id === "steeringMode" ? "Steering Mode" : "Follow-Up Mode"));
			} else if (id === "terminal.showImages") {
				strictEqual(setting.type, "boolean");
				strictEqual(ui.label, expected("Show Inline Images"));
			} else {
				strictEqual(ui.options, "runtime", "theme names remain runtime values");
				strictEqual(ui.label, expected(id === "theme.dark" ? "Dark Theme" : "Light Theme"));
			}
		}
	}
	let selectedQueue: unknown;

	if (fixture.hasModule("src/ui/overlays/pickers/queue-mode-selector.tsx")) {
		const queue = await render("src/ui/overlays/pickers/queue-mode-selector.tsx", "QueueModeSelector", {
			current: "one-at-a-time", onSelect: (value: unknown) => { selectedQueue = value; }, onCancel() {},
		});
		try {
			const node = picker(queue);
			strictEqual(node.props().title, expected("Queue mode"));
			deepStrictEqual(items(node).map(item => item.id), ["one-at-a-time", "all"]);
			strictEqual(items(node)[1]?.label, expected("All at once"));
			ok(queue.text.includes(expected("Queue Mode")));
			queue.dispatch(node, { type: "activate", item: "all" });
			strictEqual(selectedQueue, "all");
			families.push("queue");
		} finally { queue.dispose(); }
	} else {
		await settingsReplacement(["steeringMode", "followUpMode"]);
		families.push("queue-settings");
	}

	for (const spec of [
		{ file: "show-images-selector", name: "ShowImagesSelector", title: "Show images", props: { current: true }, ids: ["yes", "no"] },
		{ file: "thinking-selector", name: "ThinkingSelector", title: "Thinking level", props: { current: "high", levels: ["off", "high"] }, ids: ["off", "high"] },
	]) {
		if (!fixture.hasModule(`src/ui/overlays/pickers/${spec.file}.tsx`)) {
			strictEqual(spec.file, "show-images-selector", "only the removed images picker may use settings instead");
			await settingsReplacement(["terminal.showImages"]);
			families.push("images-settings");
			continue;
		}
		const view = await render(`src/ui/overlays/pickers/${spec.file}.tsx`, spec.name, { ...spec.props, onSelect() {}, onCancel() {} });
		try {
			const node = picker(view);
			strictEqual(node.props().title, expected(spec.title));
			deepStrictEqual(items(node).map(item => item.id), spec.ids);
			ok(view.text.length > 0);
			families.push(spec.file === "show-images-selector" ? "images" : "thinking");
		} finally { view.dispose(); }
	}

	let selectedTheme: unknown;
	if (fixture.hasModule("src/ui/overlays/pickers/theme-selector.tsx")) {
		const theme = await render("src/ui/overlays/pickers/theme-selector.tsx", "ThemeSelector", {
			current: "Theme", themes: ["Theme", "custom-user-theme"],
			onSelect: (value: unknown) => { selectedTheme = value; }, onCancel() {}, onPreview() {},
		});
		try {
			const node = picker(theme);
			strictEqual(node.props().title, expected("Theme"));
			deepStrictEqual(items(node).map(item => item.label), ["Theme", "custom-user-theme"]);
			theme.dispatch(node, { type: "activate", item: "custom-user-theme" });
			strictEqual(selectedTheme, "custom-user-theme");
			families.push("theme");
		} finally { theme.dispose(); }
	} else {
		await settingsReplacement(["theme.dark", "theme.light"]);
		families.push("theme-settings");
	}

	const account = { credentialId: 7, accountId: "account-7", position: 0, label: "Default", active: true };
	let selectedAccount: unknown;
	const accounts = await render("src/ui/overlays/pickers/session-account-selector.tsx", "SessionAccountSelector", {
		provider: "UserProvider", accounts: [account], onSelect: (value: unknown) => { selectedAccount = value; }, onCancel() {},
	});
	try {
		const node = picker(accounts);
		strictEqual(items(node)[0]?.label, "Default");
		accounts.dispatch(node, { type: "activate", item: "7" });
		strictEqual(selectedAccount, account);
		ok(accounts.text.includes("UserProvider"));
		families.push("session-account");
	} finally { accounts.dispose(); }

	const prompt = { id: 1, prompt: "Default user prompt", created_at: 1_700_000_000 };
	let selectedPrompt: unknown;
	const history = await render("src/ui/overlays/pickers/history-search.tsx", "HistorySearch", {
		source: { getRecent: () => [prompt], search: () => [prompt], delete() {} },
		onSelect: (value: unknown) => { selectedPrompt = value; }, onCancel() {}, now: () => 1_700_000_001_000,
	});
	try {
		const node = picker(history);
		strictEqual(node.props().title, expected("History"));
		const row = items(node)[0];
		ok(row);
		history.dispatch(node, { type: "activate", item: row.id });
		strictEqual(selectedPrompt, prompt.prompt);
		families.push("history");
	} finally { history.dispose(); }

	const session = {
		id: "session-1", path: "/fixture/session-1.jsonl", cwd: "/fixture", title: "Rename",
		modified: new Date(1_700_000_000_000), created: new Date(1_700_000_000_000),
		size: 12, firstMessage: "Default user prompt", allMessagesText: "Default user prompt",
	};
	let selectedSession: unknown;
	const sessions = await render("src/ui/overlays/pickers/session-selector.tsx", "SessionSelector", {
		sessions: [session], onSelect: (value: unknown) => { selectedSession = value; }, onCancel() {}, now: () => 1_700_000_001_000,
	});
	try {
		const node = picker(sessions);
		strictEqual(items(node)[0]?.label, session.title);
		ok(sessions.text.includes(expected("Resume Session")));
		sessions.dispatch(node, { type: "activate", item: session.path });
		if (hostile) ok(sessions.text.includes("globalThis.__zhompMenuInjected = true; // $&"), "hostile session title remains literal display text");
		strictEqual(selectedSession, session);
		families.push("sessions");
	} finally { sessions.dispose(); }

	const tree = await render("src/ui/overlays/pickers/tree-selector.tsx", "TreeSelector", {
		roots: [], currentLeafId: null, terminalHeight: 50, onSelect() {}, onCancel() {},
	});
	try {
		const node = picker(tree);
		strictEqual(node.props().title, expected("Session tree"));
		const tabs = node.props().tabs;
		ok(Array.isArray(tabs));
		const tabIds = tabs.map(tab => record(tab).id);
		deepStrictEqual(tabIds.filter(id => id !== "branches"), ["default", "no-tools", "user-only", "labeled-only", "all"]);
		const branches = tabs.find(tab => record(tab).id === "branches");
		if (branches) strictEqual(record(branches).label, expected("Branches"));
		ok(tree.text.includes(expected("No entries found")));
		families.push("tree");
	} finally { tree.dispose(); }

	const entry = { id: "entry-1", parentId: null, type: "message", message: { role: "user", content: [{ type: "text", text: "Default user content" }], timestamp: 1_700_000_000_000 } };
	let copied: unknown;
	const copy = await render("src/ui/overlays/pickers/copy-selector.tsx", "CopySelector", {
		entries: [entry], onPick: (value: unknown) => { copied = value; }, onCancel() {},
	});
	try {
		const node = picker(copy);
		strictEqual(node.props().title, expected("Copy"));
		copy.dispatch(node, { type: "action", act: "pick" });
		strictEqual(copied, "Default user content");
		families.push("copy");
	} finally { copy.dispose(); }
	const rewind = await render("src/ui/overlays/pickers/rewind-selector.tsx", "RewindSelector", {
		entries: [entry], onSelect() {}, onCancel() {}, terminalRows: () => 50,
	});
	try {
		ok(rewind.text.includes(expected("Rewind")));
		ok(rewind.text.includes("Default user content"));
		families.push("rewind");
	} finally { rewind.dispose(); }

	const oauth = await render("src/ui/overlays/pickers/oauth-selector.tsx", "OAuthSelector", {
		mode: "login", providers: [], auth: { credentials: { has: () => false }, keys: { source: () => undefined } }, onSelect() {}, onCancel() {},
	});
	try {
		strictEqual(picker(oauth).props().title, expected("Sign in"));
		ok(oauth.text.includes(expected("No sign-in methods available")));
		families.push("oauth");
	} finally { oauth.dispose(); }

	let pluginChoice: unknown;
	const plugin = await render("src/ui/overlays/plugins/selector.tsx", "PluginSelector", {
		marketplaceCount: 1, plugins: [{ plugin: { name: "Theme", version: "1.0", description: "Default user description" }, marketplace: "local", scope: "project" }],
		installedIds: new Set(), callbacks: { onSelect: (...value: unknown[]) => { pluginChoice = value; }, onCancel() {} },
	});
	try {
		const node = picker(plugin);
		strictEqual(node.props().title, expected("Plugins"));
		const pluginActions = node.props().actions;
		ok(Array.isArray(pluginActions));
		const installAction = pluginActions.map(record).find(action => action.id === "confirm");
		strictEqual(installAction?.label, expected("Install"), "plugin install action translates in legacy and SelectSheet pickers");
		strictEqual(items(node)[0]?.label, "Theme");
		plugin.dispatch(node, { type: "activate", item: "Theme@local#project" });
		deepStrictEqual(pluginChoice, ["Theme", "local", "project"]);
		families.push("plugins");
	} finally { plugin.dispose(); }

	const inputModule = record(await fixture.loadModule("src/modes/controllers/input-controller.ts"));
	const InputController = inputModule.InputController as new (context: Record<string, unknown>) => { presentLargePasteMenu(content: string | readonly unknown[], count: number): Promise<void> };
	const HookSelector = await component("src/ui/overlays/pickers/hook-selector.tsx", "HookSelector");
	const inserted: unknown[] = [];
	let paste: string | readonly unknown[] = "Default\nraw user content";
	const controller = new InputController({
		keybindings: { keysFor: () => ["escape"] },
		composer: {
			insertText: (value: unknown) => inserted.push(value),
			insertRichText: (value: unknown) => inserted.push(value),
			insertTextAttachment() { throw new Error("editable paste must not become an attachment"); },
		},
		async showHookSelector(title: string, options: { label: string; displayLabel?: string; description?: string }[], settings: { helpText: string }) {
			deepStrictEqual(options.map(option => option.label), ["Attach as a wrapped block", ...(typeof paste === "string" ? ["Attach as local file"] : []), "Paste inline", "Insert as editable text"]);
			let selected: string | undefined;
			const view = fixture.render(() => HookSelector({ title, options, helpText: settings.helpText, onSelect: (value: string) => { selected = value; }, onCancel() {} }));
			try {
				const node = picker(view);
				const finalLabel = hostile ? "Insert as editable text" : expected("Insert as editable text");
				strictEqual(items(node)[options.length - 1]?.label, finalLabel);
				view.dispatch(node, { type: "activate", item: String(options.length - 1) });
				return selected;
			} finally { view.dispose(); }
		},
	});
	await controller.presentLargePasteMenu(paste, 2);
	deepStrictEqual(inserted, [paste]);
	if (fixture.hasModule("src/session/scheduled-prompts.ts")) {
		paste = ["Default ", { type: "secret", id: "fixture-secret", ref: "SECRET-REF" }, " raw user content"];
		await controller.presentLargePasteMenu(paste, 1);
		strictEqual(inserted[1], paste, "rich paste atoms and their identity stay intact");
	}
	families.push("workflow");
	return families;
}
