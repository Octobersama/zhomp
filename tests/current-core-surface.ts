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
	let selectedQueue: unknown;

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

	for (const spec of [
		{ file: "show-images-selector", name: "ShowImagesSelector", title: "Show images", props: { current: true }, ids: ["yes", "no"] },
		{ file: "thinking-selector", name: "ThinkingSelector", title: "Thinking level", props: { current: "high", levels: ["off", "high"] }, ids: ["off", "high"] },
	]) {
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
		deepStrictEqual(tabs.map(tab => record(tab).id), ["default", "no-tools", "user-only", "labeled-only", "all"]);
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
		strictEqual(items(node)[0]?.label, "Theme");
		plugin.dispatch(node, { type: "activate", item: "Theme@local#project" });
		deepStrictEqual(pluginChoice, ["Theme", "local", "project"]);
		families.push("plugins");
	} finally { plugin.dispose(); }

	const inputModule = record(await fixture.loadModule("src/modes/controllers/input-controller.ts"));
	const InputController = inputModule.InputController as new (context: Record<string, unknown>) => { presentLargePasteMenu(text: string, count: number): Promise<void> };
	const HookSelector = await component("src/ui/overlays/pickers/hook-selector.tsx", "HookSelector");
	const inserted: string[] = [];
	const controller = new InputController({
		keybindings: { keysFor: () => ["escape"] },
		composer: { insertText: (value: string) => inserted.push(value), insertTextAttachment() { throw new Error("editable paste must not become an attachment"); } },
		async showHookSelector(title: string, options: { label: string; displayLabel?: string; description?: string }[], settings: { helpText: string }) {
			deepStrictEqual(options.map(option => option.label), ["Attach as a wrapped block", "Attach as local file", "Paste inline", "Insert as editable text"]);
			let selected: string | undefined;
			const view = fixture.render(() => HookSelector({ title, options, helpText: settings.helpText, onSelect: (value: string) => { selected = value; }, onCancel() {} }));
			try {
				const node = picker(view);
				const finalLabel = hostile ? "Insert as editable text" : expected("Insert as editable text");
				strictEqual(items(node)[3]?.label, finalLabel);
				view.dispatch(node, { type: "activate", item: "3" });
				return selected;
			} finally { view.dispose(); }
		},
	});
	await controller.presentLargePasteMenu("Default\nraw user content", 2);
	deepStrictEqual(inserted, ["Default\nraw user content"]);
	families.push("workflow");
	return families;
}
