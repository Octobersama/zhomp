import { deepStrictEqual, ok, strictEqual } from "node:assert";
import type { CurrentUiFixture, CurrentUiNode, CurrentUiRender } from "./current-ui-fixtures";

interface Signal<T> {
	(): T;
	set(value: T): void;
}

interface ChangedFile {
	path: string;
	kind: "modified" | "untracked";
	area: "unstaged" | "staged";
}

interface GitViewState {
	cwd: string;
	branch: string;
	clean: boolean;
	unstaged: ChangedFile[];
	staged: ChangedFile[];
	headCommit: null;
}

interface SidebarRow {
	kind: string;
	area?: string;
	left?: number;
}

interface SidebarModel {
	viewStyle: Signal<"path" | "tree">;
	summary: Signal<{ text: string; cursor: number }>;
	runAction(action: string): boolean;
	layout(width: number, height: number): { rows: readonly SidebarRow[] };
	handleClick(row: number, column: number): void;
}

interface GitAppModel {
	currentFile: Signal<ChangedFile | null>;
	contents: Signal<unknown>;
	sidebar: SidebarModel;
	pane: {
		mode: string;
		setDocument(document: unknown, state: string): void;
		setAsset(path: string, before: unknown, after: unknown): void;
	};
	dispose(): void;
}

interface AppModelModule {
	GitAppModel: new (host: unknown, options: { columns(): number }) => GitAppModel;
}

interface AppModule {
	GitApp(props: { app: GitAppModel; media(): boolean }): unknown;
}

interface SidebarModelModule {
	SidebarModel: new (state: () => GitViewState, host: { onAction(action: { type: string }): void }) => SidebarModel;
}

interface HelpGroup {
	title: string;
	rows: readonly { keys: readonly string[]; label: string }[];
}

interface HelpModule {
	GIT_SHORTCUTS: readonly HelpGroup[];
	GitHelp(props: { onClose(): void }): unknown;
}

interface DocumentModule {
	buildDiffDocument(before: string, after: string, path: string): unknown;
}

function textValue(value: unknown): string {
	if (typeof value === "string") return value;
	if (Array.isArray(value)) return value.map(textValue).join("");
	if (value !== null && typeof value === "object" && "t" in value && typeof value.t === "string") return value.t;
	return "";
}

function nodeText(node: CurrentUiNode): string {
	const props = node.props();
	return textValue(props.text ?? props.spans ?? props.label) + node.children().map(nodeText).join("");
}

function role(surface: CurrentUiRender, name: string): CurrentUiNode {
	const node = surface.nodes().find(candidate => candidate.props().role === name);
	ok(node, `Missing real Git node ${name}`);
	return node;
}

/** Current Git JSX/model consumption with no repository, command runner or polling loop. */
export async function assertCurrentGitSurface(
	fixture: CurrentUiFixture,
	translated: boolean,
	dictionary: Readonly<Record<string, string>>,
): Promise<string[]> {
	const expected = (source: string): string => translated ? (dictionary[source] ?? source) : source;
	const [appModels, apps, sidebarModels, help, documents] = await Promise.all([
		fixture.loadModule("src/ui/apps/git/app-model.ts") as Promise<AppModelModule>,
		fixture.loadModule("src/ui/apps/git/app.tsx") as Promise<AppModule>,
		fixture.loadModule("src/ui/apps/git/sidebar-model.ts") as Promise<SidebarModelModule>,
		fixture.loadModule("src/ui/apps/git/help.tsx") as Promise<HelpModule>,
		fixture.loadModule("src/ui/apps/git/document.ts") as Promise<DocumentModule>,
	]);
	const untracked: ChangedFile = { path: "user/Untracked.ts", kind: "untracked", area: "unstaged" };
	const staged: ChangedFile = { path: "user/Staged.ts", kind: "modified", area: "staged" };
	const state: GitViewState = {
		cwd: "C:/fixture/git-display-only",
		branch: "user/Before-After",
		clean: false,
		unstaged: [untracked],
		staged: [staged],
		headCommit: null,
	};
	const unexpectedOperation = (): never => { throw new Error("Git display probe attempted a repository or generation operation"); };
	const host = {
		model: {
			...state,
			refresh: unexpectedOperation,
			loadChangeStats: unexpectedOperation,
			loadHeadFiles: unexpectedOperation,
			streamContents: unexpectedOperation,
			stage: unexpectedOperation,
			unstage: unexpectedOperation,
			discard: unexpectedOperation,
			commit: unexpectedOperation,
			applyPatch: unexpectedOperation,
		},
		createAvatarSource: unexpectedOperation,
		aiStage: unexpectedOperation,
		generateCommitMessage: unexpectedOperation,
	};
	const app = new appModels.GitAppModel(host, { columns: () => 800 });
	const surface = fixture.render(() => apps.GitApp({ app, media: () => true }), { width: 800, height: 60 });
	try {
		// The model supplies its actual default empty message; the probe never substitutes translated text.
		ok(nodeText(role(surface, "omp.app.git.empty")).includes(expected("No changes")));
		ok(surface.text.includes(expected("No changes")), "The real Git painter must display its empty message");
		strictEqual(nodeText(role(surface, "omp.app.git.branch")), translated
			? expected("on {branch}").replace("{branch}", state.branch)
			: state.branch);
		strictEqual(host.model.branch, state.branch, "branch label translation must not change model data");

		for (const [file, badge] of [[untracked, "Untracked"], [staged, "Staged"]] as const) {
			app.currentFile.set(file);
			const badgeNode = surface.nodes("badge").find(node => node.props().text === expected(badge));
			ok(badgeNode, `Missing ${badge} scope badge`);
			strictEqual(nodeText(role(surface, "omp.app.git.path")), file.path);
		}

		const style = surface.nodes("tabs").find(node => {
			const items = node.props().items as readonly { id: string }[] | undefined;
			return items?.some(item => item.id === "path") && items.some(item => item.id === "tree");
		});
		ok(style, "The real Git sidebar must expose its Path/Tree selector");
		deepStrictEqual(style.props().items, [
			{ id: "path", label: expected("Path") },
			{ id: "tree", label: expected("Tree") },
		]);
		for (const id of ["path", "tree"] as const) {
			ok(surface.dispatch(style, { type: "select", item: id }));
			strictEqual(app.sidebar.viewStyle(), id, "translated labels must retain canonical style IDs");
		}

		strictEqual(nodeText(role(surface, "omp.app.git.summary")), expected("Summary"));
		app.sidebar.summary.set({ text: "Summary", cursor: 7 });
		strictEqual(nodeText(role(surface, "omp.app.git.summary")), "Summary", "user summary text matching a dictionary key stays original");
		ok(app.sidebar.runAction("edit-summary"));
		const summaryInput = role(surface, "omp.app.git.summary.on").children().find(node => node.kind === "input");
		ok(summaryInput, "The summary editor must expose its real input");
		strictEqual(summaryInput.props().placeholder, expected("Summary"));
		strictEqual(summaryInput.props().text, "Summary");

		const document = documents.buildDiffDocument("Summary\n", "Description\n", untracked.path);
		app.currentFile.set(untracked);
		app.pane.setDocument(document, "ready");
		app.pane.mode = "inline";
		const diff = role(surface, "omp.app.git.diff");
		strictEqual(diff.props().path, untracked.path);
		strictEqual(diff.props().mode, "unified");
		const diffText = diff.props().text;
		ok(typeof diffText === "string" && diffText.includes("-Summary") && diffText.includes("+Description"), "diff content must not be translated");

		const before = { kind: "binary", byteLength: 12 };
		const after = { kind: "binary", byteLength: 24 };
		app.contents.set({ kind: "asset", old: before, new: after });
		app.pane.setAsset(untracked.path, before, after);
		const assetHeads = surface.nodes().filter(node => node.props().role === "omp.app.git.media-head").map(nodeText);
		deepStrictEqual(assetHeads, [
			`${expected("Before")} · ${expected("Binary")}`,
			`${expected("After")} · ${expected("Binary")}`,
		]);
		const assetText = surface.text;
		ok(assetText.includes(expected("Before")) && assetText.includes(expected("After")), "The real Git painter must display both asset headings");
	} finally {
		surface.dispose();
		app.dispose();
	}

	// These are real model hit tests with capture-only callbacks, not staging operations.
	const actions: { type: string }[] = [];
	const sidebar = new sidebarModels.SidebarModel(() => state, { onAction: action => actions.push(action) });
	const pathWidth = 4 + Bun.stringWidth(expected("Path"));
	const treeWidth = 4 + Bun.stringWidth(expected("Tree"));
	const stagePill = ` ${expected("Stage All")} `;
	const unstagePill = ` ${expected("Unstage All")} `;
	const width = Math.max(120, pathWidth + treeWidth + Bun.stringWidth(stagePill) + Bun.stringWidth(unstagePill) + 40);
	const height = 60;
	const layout = sidebar.layout(width, height);
	const toggleRow = layout.rows.findIndex(row => row.kind === "toggle");
	ok(toggleRow >= 0, "The real sidebar layout must expose its style pills");
	const left = layout.rows[toggleRow]?.left;
	ok(typeof left === "number");
	sidebar.handleClick(toggleRow, left + pathWidth - 1);
	strictEqual(sidebar.viewStyle(), "path", "last display cell of Path must select path");
	sidebar.handleClick(toggleRow, left + pathWidth);
	strictEqual(sidebar.viewStyle(), "path", "the inter-pill gap must not select Tree");
	sidebar.handleClick(toggleRow, left + pathWidth + 1);
	strictEqual(sidebar.viewStyle(), "tree", "first display cell of Tree must select tree");
	sidebar.handleClick(toggleRow, left + pathWidth + 1 + treeWidth);
	strictEqual(sidebar.viewStyle(), "tree", "the cell after Tree must not select another style");

	for (const [area, pill, rightExtra, action] of [
		["unstaged", stagePill, 4, "stage"],
		["staged", unstagePill, 0, "unstage"],
	] as const) {
		const rows = sidebar.layout(width, height).rows;
		const rowIndex = rows.findIndex(row => row.kind === "section" && row.area === area);
		ok(rowIndex >= 0, `Missing ${area} section hit row`);
		const pillWidth = Bun.stringWidth(pill);
		const from = width - 1 - pillWidth - rightExtra;
		const to = from + pillWidth;
		const previousActions = actions.length;
		sidebar.handleClick(rowIndex, from - 1);
		strictEqual(actions.length, previousActions, `${area} leading outside cell must not stage`);
		const currentRow = sidebar.layout(width, height).rows.findIndex(row => row.kind === "section" && row.area === area);
		sidebar.handleClick(currentRow, to);
		strictEqual(actions.length, previousActions, `${area} trailing outside cell must not stage`);
		const activeRow = sidebar.layout(width, height).rows.findIndex(row => row.kind === "section" && row.area === area);
		sidebar.handleClick(activeRow, to - 1);
		strictEqual(actions.length, previousActions + 1, `${area} final display cell must retain its action`);
		strictEqual(actions.at(-1)?.type, action);
	}

	deepStrictEqual(help.GIT_SHORTCUTS.map(group => group.title), ["Move", "Stage", "View", "Commit"]);
	deepStrictEqual(help.GIT_SHORTCUTS.map(group => group.rows.map(row => [...row.keys])), [
		[["up", "down"], ["left", "right"], ["enter"], ["tab"], ["]", "["], ["alt+down", "alt+up"], ["g", "shift+g"]],
		[["space"], ["s", "u"], ["shift+up", "shift+down"], ["x"], ["delete"]],
		[["v"], ["1", "2", "3", "4"], ["w"], ["b"], ["t"], ["r"]],
		[["c"], ["escape"], ["q"]],
	]);
	strictEqual(help.GIT_SHORTCUTS[0]?.rows[0]?.label, "Move the selection", "canonical shortcut descriptions stay English");
	let closed = false;
	const helpSurface = fixture.render(() => help.GitHelp({ onClose: () => { closed = true; } }), { width: 800, height: 60 });
	try {
		const sections = helpSurface.nodes("section");
		deepStrictEqual(sections.map(node => (node as CurrentUiNode & { key(): string | undefined }).key()), ["Move", "Stage", "View", "Commit"]);
		deepStrictEqual(sections.map(node => node.props().head), ["Move", "Stage", "View", "Commit"].map(expected));
		for (const table of helpSurface.nodes("table")) {
			const columns = table.props().cols as readonly { id: string; head: string }[];
			deepStrictEqual(columns.map(column => column.id), ["keys", "does"]);
			deepStrictEqual(columns.map(column => column.head), [expected("Keys"), expected("Action")]);
		}
		ok(helpSurface.text.includes(expected("Move the selection")), "real help rows must show their display translation");
		ok(helpSurface.key(role(helpSurface, "omp.app.git.help"), "escape"));
		strictEqual(closed, true);
	} finally {
		helpSurface.dispose();
	}
	return ["git"];
}
