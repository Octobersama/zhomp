import { CONTEXT_MENU_MODULES } from "./menu-context";
import { GIT_MENU_MODULES } from "./menu-git";
import { DASHBOARD_MENU_MODULES } from "./menu-dashboards";
import { MANAGEMENT_MENU_MODULES } from "./menu-management";
import { DIALOG_MENU_MODULES } from "./menu-dialogs";
import { AGENT_VIEW_MENU_MODULES } from "./menu-agent-views";
import { COMMAND_MENU_MODULES } from "./menu-command-menus";
import { WORKFLOW_MENU_MODULES } from "./menu-workflow";
import { EXTENSION_MENU_MODULES } from "./menu-extensions";
import { SETUP_MENU_MODULES } from "./menu-setup";
import { STARTUP_MENU_MODULES } from "./menu-startup";
import { WELCOME_MENU_MODULES } from "./menu-welcome";
import { PROCESS_MENU_MODULES } from "./menu-process";
import { CURRENT_MENU_MODULES } from "./menu-current";

export interface MenuPatch {
	before: string;
	after: string;
	count?: number;
}

export interface MenuModule {
	root: "agent" | "tui";
	path: string;
	patches: readonly MenuPatch[];
	/** Required common patches plus exactly one fully matching source variant. */
	variants?: readonly (readonly MenuPatch[])[];
}

/** Share unchanged anchors while retaining one complete legacy or current source shape. */
export function withMenuVariant(module: MenuModule, replaced: readonly string[], current: readonly MenuPatch[]): MenuModule {
	const anchors = new Set(replaced);
	const previous = module.patches.filter(patch => anchors.has(patch.before));
	// An added-only shape must be wholly absent on older hosts, never partially present.
	const shapes = [previous.length > 0 ? previous : current.map(patch => ({ ...patch, count: 0 })), current];
	return {
		...module,
		patches: module.patches.filter(patch => !anchors.has(patch.before)),
		variants: module.variants?.flatMap(variant => shapes.map(shape => [...variant, ...shape])) ?? shapes,
	};
}

const LEGACY_SESSION_RESUME_LABEL: MenuPatch = {
	before: 'this.#actionLabel = options.actionLabel ?? "Resume";',
	after: 'this.#actionLabel = options.actionLabel ?? __zhompMenuText("Resume");',
};

const SESSION_SELECTOR_BOUND_DELETE_PATCHES: readonly MenuPatch[] = [
	{ before: 'if (keys.length > 0) hints.push({ keys, label: "delete" });', after: 'if (keys.length > 0) hints.push({ keys, label: __zhompMenuText("delete") });' },
	{ before: 'pickerAction("delete", "Delete", bindingKeys("app.session.delete"))', after: 'pickerAction("delete", __zhompMenuText("Delete"), bindingKeys("app.session.delete"))' },
	{ before: '${deleteKeys.length > 0 ? `${formatKeyHints(deleteKeys)} delete · ` : ""}', after: '${deleteKeys.length > 0 ? __zhompMenuText("{keys} delete ·", { keys: formatKeyHints(deleteKeys) }) : ""}' },
	{ before: '${this.#onRename ? `${formatKeyHint("f2")} rename · ` : ""}', after: '${this.#onRename ? `${formatKeyHint("f2")} ${__zhompMenuText("rename")} · ` : ""}' },
	{ before: '${pinKey ? `${formatKeyHint(pinKey)} ${pin.label} · ` : ""}', after: '${pinKey ? `${formatKeyHint(pinKey)} ${pin.label === "pin" ? __zhompMenuText("pin") : __zhompMenuText("unpin")} · ` : ""}' },
	{ before: '${formatKeyHint("enter")} select', after: '${__zhompMenuText("{key} select", { key: formatKeyHint("enter") })}' },
	{ before: '${formatKeyHint("tab")} ${scopeHint}', after: '${__zhompMenuText("{key} {scope}", { key: formatKeyHint("tab"), scope: scopeHint })}' },
	{ before: '${cancel} cancel', after: '${__zhompMenuText("{key} cancel", { key: cancel })}' },
	{ before: 'new OverlayPanel("Rename Session")', after: 'new OverlayPanel(__zhompMenuText("Rename Session"))' },
	{ before: 'this.#showError("Failed to rename session.")', after: 'this.#showError(__zhompMenuText("Failed to rename session."))' },
	{ before: 'label: "Rename session",', after: 'label: __zhompMenuText("Rename session"),' },
	{ before: 'empty: "cancel",', after: 'empty: __zhompMenuText("cancel"),' },
	{ before: 'pickerAction("rename", "Rename", "f2")', after: 'pickerAction("rename", __zhompMenuText("Rename"), "f2")' },
	{ before: 'pickerAction("pin", pin.label === "pin" ? "Pin" : "Unpin", bindingKeys(pin.binding))', after: 'pickerAction("pin", pin.label === "pin" ? __zhompMenuText("Pin") : __zhompMenuText("Unpin"), bindingKeys(pin.binding))' },
	{ before: '{ keys: ["f2"], label: "rename" }', after: '{ keys: ["f2"], label: __zhompMenuText("rename") }' },
	{ before: 'actionHint(pin.binding, pin.label)', after: 'actionHint(pin.binding, pin.label === "pin" ? __zhompMenuText("pin") : __zhompMenuText("unpin"))' },
];

export const MENU_MODULES: readonly MenuModule[] = [
	...CONTEXT_MENU_MODULES,
	{
		root: "agent", path: "src/modes/local-file-editor.ts",
		patches: [
			{ before: 'const PICKER_TITLE = "Open local:// file in external editor";', after: 'const PICKER_TITLE = __zhompMenuText("Open local:// file in external editor");' },
			{ before: 'ctx.showStatus("No local:// files in this session yet.")', after: 'ctx.showStatus(__zhompMenuText("No local:// files in this session yet."))' },
			{ before: 'ctx.showStatus("/local is host-only during a collab session")', after: 'ctx.showStatus(__zhompMenuText("/local is host-only during a collab session"))' },
			{ before: 'ctx.showWarning("No editor configured. Set $VISUAL or $EDITOR environment variable.")', after: 'ctx.showWarning(__zhompMenuText("No editor configured. Set $VISUAL or $EDITOR environment variable."))' },
			{ before: 'throw new Error("Enter a local:// file name.")', after: 'throw new Error(__zhompMenuText("Enter a local:// file name."))' },
		],
	},
	...GIT_MENU_MODULES,
	...DASHBOARD_MENU_MODULES,
	...MANAGEMENT_MENU_MODULES,
	...DIALOG_MENU_MODULES,
	...AGENT_VIEW_MENU_MODULES,
	...COMMAND_MENU_MODULES,
	...WORKFLOW_MENU_MODULES,
	...EXTENSION_MENU_MODULES,
	...SETUP_MENU_MODULES,
	...STARTUP_MENU_MODULES,
	...WELCOME_MENU_MODULES,
	...PROCESS_MENU_MODULES,
	{
		root: "tui",
		path: "src/overlays/settings-selector.ts",
		patches: [
			{ before: 'topBorder(width, "Settings")', after: 'topBorder(width, __zhompMenuText("Settings"))', count: 1 },
			{ before: 'overlayCard("omp.overlay.settings", "Settings", children)', after: 'overlayCard("omp.overlay.settings", __zhompMenuText("Settings"), children)', count: 1 },
			{ before: 'title: "omp settings",', after: 'title: `omp ${__zhompMenuText("Settings")}`,' , count: 1 },
			{ before: 'emptyText: "No matching settings"', after: 'emptyText: __zhompMenuText("No matching settings")', count: 1 },
			{ before: 'const countText = this.#searchMatchCount === 1 ? "1 match" : `${this.#searchMatchCount} matches`;', after: 'const countText = this.#searchMatchCount === 1 ? __zhompMenuText("1 match") : __zhompMenuText("{count} matches", { count: this.#searchMatchCount });', count: 1 },
			{ before: 'const countText = count === 1 ? "1 match" : `${count} matches`;', after: 'const countText = count === 1 ? __zhompMenuText("1 match") : __zhompMenuText("{count} matches", { count });', count: 1 },
			{ before: 'theme.fg("muted", "Preview:")', after: 'theme.fg("muted", __zhompMenuText("Preview:"))', count: 1 },
			{ before: 'const close = actionHint("tui.select.cancel", "close");', after: 'const close = actionHint("tui.select.cancel", __zhompMenuText("close"));', count: 1 },
			{ before: 'label: "switch tabs"', after: 'label: __zhompMenuText("switch tabs")', count: 3 },
			{ before: 'actionHint("tui.select.confirm", "change")', after: 'actionHint("tui.select.confirm", __zhompMenuText("change"))', count: 1 },
			{ before: '{ keys: ["tab"], label: "jump tabs" }', after: '{ keys: ["tab"], label: __zhompMenuText("jump tabs") }', count: 1 },
			{ before: 'actionHint("tui.select.cancel", "exit search")', after: 'actionHint("tui.select.cancel", __zhompMenuText("exit search"))', count: 1 },
			{ before: 'actionHint(["tui.select.up", "tui.select.down"], "jump sections")', after: 'actionHint(["tui.select.up", "tui.select.down"], __zhompMenuText("jump sections"))', count: 1 },
			{ before: '{ keys: ["tab", ...confirmKeys], label: "to settings" }', after: '{ keys: ["tab", ...confirmKeys], label: __zhompMenuText("to settings") }', count: 1 },
			{ before: '{ keys: [], label: "type to search" }', after: '{ keys: [], label: __zhompMenuText("type to search") }', count: 1 },
			{ before: 'const switchTabs = `${formatKeyHints(["left", "right"])} to switch tabs`;', after: 'const switchTabs = __zhompMenuText("{keys} to switch tabs", { keys: formatKeyHints(["left", "right"]) });', count: 1 },
			{ before: 'return `${confirm} to change · ${tab} to jump tabs · ${cancel} to exit search`;', after: 'return __zhompMenuText("{confirm} to change · {tab} to jump tabs · {cancel} to exit search", { confirm, tab, cancel });', count: 1 },
			{ before: 'return `${tab} to switch tabs · ${cancel} to close`;', after: 'return __zhompMenuText("{tab} to switch tabs · {cancel} to close", { tab, cancel });', count: 1 },
			{ before: 'return `${editorKeys("tui.select.up", "tui.select.down")} to jump sections · ${tab}/${confirm} to settings · ${switchTabs} · ${cancel} to close`;', after: 'return __zhompMenuText("{upDown} to jump sections · {tab}/{confirm} to settings · {switchTabs} · {cancel} to close", { upDown: editorKeys("tui.select.up", "tui.select.down"), tab, confirm, switchTabs, cancel });', count: 1 },
			{ before: 'const nav = this.#hasSectionJump ? `${tab} to jump sections · ${switchTabs}` : `${tab} to switch tabs`;', after: 'const nav = this.#hasSectionJump ? __zhompMenuText("{tab} to jump sections · {switchTabs}", { tab, switchTabs }) : __zhompMenuText("{tab} to switch tabs", { tab });', count: 1 },
			{ before: 'return `${confirm}/${formatKeyHint("space")} to change · ${nav} · Type to search · ${cancel} to close`;', after: 'return __zhompMenuText("{confirm}/{space} to change · {nav} · Type to search · {cancel} to close", { confirm, space: formatKeyHint("space"), nav, cancel });', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/components/form.ts",
		patches: [
			{ before: 'options.previewLabel ?? "Preview:"', after: 'options.previewLabel ?? __zhompMenuText("Preview:")', count: 1 },
			{ before: 'title: options.label ?? "Select"', after: 'title: options.label ?? __zhompMenuText("Select")', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/composer-shape-preview.ts",
		patches: [
			{ before: 'text([span("Preview:", "muted")])', after: 'text([span(__zhompMenuText("Preview:"), "muted")])', count: 1 },
			{ before: 'theme.fg("muted", "Preview:")', after: 'theme.fg("muted", __zhompMenuText("Preview:"))', count: 1 },
			{ before: 'placeholder: "Ask anything, edit files, run tools"', after: 'placeholder: __zhompMenuText("Ask anything, edit files, run tools")', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/model-picker.ts",
		patches: [
			{ before: 'const STATUS_HINT = "Session-only switch — role models stay unchanged";', after: 'const STATUS_HINT = __zhompMenuText("Session-only switch — role models stay unchanged");', count: 1 },
			{ before: 'const QUICK_ROLE_STATUS_HINT = "Quick role switch — applies its model and thinking for this session";', after: 'const QUICK_ROLE_STATUS_HINT = __zhompMenuText("Quick role switch — applies its model and thinking for this session");', count: 1 },
			{ before: 'const TASK_STATUS_HINT = "Task subagent switch — spawned task agents use this model (session-only)";', after: 'const TASK_STATUS_HINT = __zhompMenuText("Task subagent switch — spawned task agents use this model (session-only)");', count: 1 },
			{ before: 'const close = `${editorKey("tui.select.cancel")} close`;', after: 'const close = __zhompMenuText("{key} close", { key: editorKey("tui.select.cancel") });', count: 1 },
			{ before: 'return `${upDown} roles · ${enter} apply role model · type to search · ${close}`;', after: 'return __zhompMenuText("{upDown} roles · {enter} apply role model · type to search · {close}", { upDown, enter, close });', count: 1 },
			{ before: 'noun: mode === "role" ? "roles" : "models",', after: 'noun: mode === "role" ? __zhompMenuText("roles") : __zhompMenuText("models"),', count: 1 },
			{ before: 'empty: mode === "role" ? `No quick roles in the ${cycleKey} cycle` : "No models available",', after: 'empty: mode === "role" ? __zhompMenuText("No quick roles in the {cycle} cycle", { cycle: cycleKey }) : __zhompMenuText("No models available"),', count: 1 },
			{ before: 'actionHint(["tui.select.up", "tui.select.down"], mode === "role" ? "roles" : "models")', after: 'actionHint(["tui.select.up", "tui.select.down"], mode === "role" ? __zhompMenuText("roles") : __zhompMenuText("models"))', count: 1 },
			{ before: '{ keys: [], label: "type to search" },', after: '{ keys: [], label: __zhompMenuText("type to search") },', count: 1 },
			{ before: 'hints.push({ keys: ["@"], label: "quick roles" });', after: 'hints.push({ keys: ["@"], label: __zhompMenuText("quick roles") });', count: 1 },
			{ before: 'hints.push(actionHint("tui.select.cancel", "close"));', after: 'hints.push(actionHint("tui.select.cancel", __zhompMenuText("close")));', count: 1 },
			{ before: 'label: this.#taskMode ? "session model" : "task model"', after: 'label: this.#taskMode ? __zhompMenuText("session model") : __zhompMenuText("task model")', count: 1 },
			{ before: 'footer += ` · ${formatKeyHint(this.#taskModeKey)} ${this.#taskMode ? "session model" : "task model"}`;', after: 'footer += ` · ${formatKeyHint(this.#taskModeKey)} ${__zhompMenuText(this.#taskMode ? "session model" : "task model")}`;', count: 1 },
		],
		variants: [
			[
				{ before: 'const SELECT_ONLY_STATUS_HINT = "Selection only — does not change the session model";', after: 'const SELECT_ONLY_STATUS_HINT = __zhompMenuText("Selection only — does not change the session model");', count: 1 },
				{ before: 'return `${upDown} models · ${enter} use for Task subagents · type to search · ${close}`;', after: 'return __zhompMenuText("{upDown} models · {enter} use for Task subagents · type to search · {close}", { upDown, enter, close });', count: 1 },
				{ before: 'return `${upDown} models · ${enter} select model · type to search · ${close}`;', after: 'return __zhompMenuText("{upDown} models · {enter} select model · type to search · {close}", { upDown, enter, close });', count: 1 },
				{ before: 'return `${upDown} models · ${enter} use for this session · type to search · @ quick roles · ${close}`;', after: 'return __zhompMenuText("{upDown} models · {enter} use for this session · type to search · @ quick roles · {close}", { upDown, enter, close });', count: 1 },
				{ before: 'this.#taskMode ? "Switch Task Model" : selectionOnly ? "Select Model" : "Switch Model"', after: 'this.#taskMode ? __zhompMenuText("Switch Task Model") : selectionOnly ? __zhompMenuText("Select Model") : __zhompMenuText("Switch Model")', count: 1 },
				{ before: 'title: mode === "task" ? "Switch task model" : mode === "selection" ? "Select model" : "Switch model",', after: 'title: mode === "task" ? __zhompMenuText("Switch task model") : mode === "selection" ? __zhompMenuText("Select model") : __zhompMenuText("Switch model"),', count: 1 },
				{ before: 'mode === "task" || mode === "selection" ? "Search models…" : "Search models, @ for quick roles…",', after: 'mode === "task" || mode === "selection" ? __zhompMenuText("Search models…") : __zhompMenuText("Search models, @ for quick roles…"),', count: 1 },
				{ before: 'mode === "role"\n\t\t\t\t\t\t\t? "Apply role"\n\t\t\t\t\t\t\t: mode === "task"\n\t\t\t\t\t\t\t\t? "Use for Task subagents"\n\t\t\t\t\t\t\t\t: mode === "selection"\n\t\t\t\t\t\t\t\t\t? "Select model"\n\t\t\t\t\t\t\t\t\t: "Use for session",', after: 'mode === "role"\n\t\t\t\t\t\t\t? __zhompMenuText("Apply role")\n\t\t\t\t\t\t\t: mode === "task"\n\t\t\t\t\t\t\t\t? __zhompMenuText("Use for Task subagents")\n\t\t\t\t\t\t\t\t: mode === "selection"\n\t\t\t\t\t\t\t\t\t? __zhompMenuText("Select model")\n\t\t\t\t\t\t\t\t\t: __zhompMenuText("Use for session"),', count: 1 },
				{ before: 'pickerAction("task", "Task model",', after: 'pickerAction("task", __zhompMenuText("Task model"),', count: 1 },
				{ before: 'query.length > 0 ? { ...CLOSE_ACTION, label: "Clear search" } : CLOSE_ACTION,', after: 'query.length > 0 ? { ...CLOSE_ACTION, label: __zhompMenuText("Clear search") } : CLOSE_ACTION,', count: 1 },
				{ before: '? "apply role model"\n\t\t\t\t\t\t: mode === "task"\n\t\t\t\t\t\t\t? "use for Task subagents"\n\t\t\t\t\t\t\t: mode === "selection"\n\t\t\t\t\t\t\t\t? "select model"\n\t\t\t\t\t\t\t\t: "use for this session",', after: '? __zhompMenuText("apply role model")\n\t\t\t\t\t\t: mode === "task"\n\t\t\t\t\t\t\t? __zhompMenuText("use for Task subagents")\n\t\t\t\t\t\t\t: mode === "selection"\n\t\t\t\t\t\t\t\t? __zhompMenuText("select model")\n\t\t\t\t\t\t\t\t: __zhompMenuText("use for this session"),', count: 1 },
				{ before: 'head: mode === "task" ? "Switch Task Model" : mode === "selection" ? "Select Model" : "Switch Model",', after: 'head: mode === "task" ? __zhompMenuText("Switch Task Model") : mode === "selection" ? __zhompMenuText("Select Model") : __zhompMenuText("Switch Model"),', count: 1 },
			],
			[
				{ before: 'const provider = `${formatKeyHint("tab")} provider`;', after: 'const provider = __zhompMenuText("{key} provider", { key: formatKeyHint("tab") });', count: 1 },
				{ before: 'const level = thinking ? ` · ${formatKeyHint("left")}/${formatKeyHint("right")} thinking` : "";', after: 'const level = thinking ? __zhompMenuText(" · {left}/{right} thinking", { left: formatKeyHint("left"), right: formatKeyHint("right") }) : "";', count: 1 },
				{ before: 'return `${upDown} models · ${enter} use for Task subagents · ${provider} · type to search · ${close}`;', after: 'return __zhompMenuText("{upDown} models · {enter} use for Task subagents · {provider} · type to search · {close}", { upDown, enter, provider, close });', count: 1 },
				{ before: 'return `${upDown} models · ${enter} use for this session · ${provider}${level} · type to search · @ quick roles · ${close}`;', after: 'return __zhompMenuText("{upDown} models · {enter} use for this session · {provider}{level} · type to search · @ quick roles · {close}", { upDown, enter, provider, level, close });', count: 1 },
				{ before: 'out.push(topBorder(width, this.#taskMode ? "Switch Task Model" : "Switch Model", borderColor));', after: 'out.push(topBorder(width, this.#taskMode ? __zhompMenuText("Switch Task Model") : __zhompMenuText("Switch Model"), borderColor));', count: 1 },
				{ before: 'title: "Switch model", subtitle: [span(this.#configError, "error")]', after: 'title: __zhompMenuText("Switch model"), subtitle: [span(this.#configError, "error")]', count: 1 },
				{ before: 'placeholder: mode === "task" ? "Search Task models…" : "Search, @ for roles…",', after: 'placeholder: mode === "task" ? __zhompMenuText("Search Task models…") : __zhompMenuText("Search, @ for roles…"),', count: 1 },
				{ before: 'pickerAction("task", "Task / Main",', after: 'pickerAction("task", __zhompMenuText("Task / Main"),', count: 1 },
				{ before: '[AUTO_THINKING]: "Auto",', after: '[AUTO_THINKING]: __zhompMenuText("Auto"),', count: 1 },
				{ before: '[ThinkingLevel.Off]: "Off",', after: '[ThinkingLevel.Off]: __zhompMenuText("Off"),', count: 1 },
				{ before: '[ThinkingLevel.Minimal]: "Min",', after: '[ThinkingLevel.Minimal]: __zhompMenuText("Min"),', count: 1 },
				{ before: '[ThinkingLevel.Low]: "Low",', after: '[ThinkingLevel.Low]: __zhompMenuText("Low"),', count: 1 },
				{ before: '[ThinkingLevel.Medium]: "Med",', after: '[ThinkingLevel.Medium]: __zhompMenuText("Med"),', count: 1 },
				{ before: '[ThinkingLevel.High]: "High",', after: '[ThinkingLevel.High]: __zhompMenuText("High"),', count: 1 },
				{ before: '[ThinkingLevel.XHigh]: "XHigh",', after: '[ThinkingLevel.XHigh]: __zhompMenuText("XHigh"),', count: 1 },
				{ before: '[ThinkingLevel.Max]: "Max",', after: '[ThinkingLevel.Max]: __zhompMenuText("Max"),', count: 1 },
				{ before: 'disabled: model.reasoning ? `${model.name} picks its own effort` : `${model.name} does not reason`,', after: 'disabled: model.reasoning ? __zhompMenuText("{model} picks its own effort", { model: model.name }) : __zhompMenuText("{model} does not reason", { model: model.name }),', count: 1 },
				{ before: 'theme.fg("dim", " · no thinking")', after: 'theme.fg("dim", __zhompMenuText(" · no thinking"))', count: 1 },
				{ before: 'theme.fg("muted", " · thinking ")', after: 'theme.fg("muted", __zhompMenuText(" · thinking "))', count: 1 },
				{ before: 'label: "Thinking",', after: 'label: __zhompMenuText("Thinking"),', count: 1 },
				{ before: 'label:\n\t\t\t\t\tmode === "role"\n\t\t\t\t\t\t? "apply role model"\n\t\t\t\t\t\t: mode === "task"\n\t\t\t\t\t\t\t? "use for Task subagents"\n\t\t\t\t\t\t\t: "use for this session",', after: 'label:\n\t\t\t\t\tmode === "role"\n\t\t\t\t\t\t? __zhompMenuText("apply role model")\n\t\t\t\t\t\t: mode === "task"\n\t\t\t\t\t\t\t? __zhompMenuText("use for Task subagents")\n\t\t\t\t\t\t\t: __zhompMenuText("use for this session"),', count: 1 },
				{ before: 'head: this.#taskMode ? "Switch Task Model" : "Switch Model",', after: 'head: this.#taskMode ? __zhompMenuText("Switch Task Model") : __zhompMenuText("Switch Model"),', count: 1 },
			],
		],
	},
	{
		root: "tui",
		path: "src/overlays/thinking-selector.ts",
		patches: [
			{ before: 'super("Thinking Level", "omp.overlay.thinking")', after: 'super(__zhompMenuText("Thinking Level"), "omp.overlay.thinking")', count: 1 },
			{ before: 'title: "Thinking level",', after: 'title: __zhompMenuText("Thinking level"),', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/session-selector.ts",
		patches: [
			{ before: 'const PINNED_GROUP = { id: "pinned", label: "Pinned" };', after: 'const PINNED_GROUP = { id: "pinned", label: __zhompMenuText("Pinned") };', count: 1 },
			{ before: 'if (at >= startOfToday) return { id: "today", label: "Today" };', after: 'if (at >= startOfToday) return { id: "today", label: __zhompMenuText("Today") };', count: 1 },
			{ before: 'if (at >= startOfToday - DAY_MS) return { id: "yesterday", label: "Yesterday" };', after: 'if (at >= startOfToday - DAY_MS) return { id: "yesterday", label: __zhompMenuText("Yesterday") };', count: 1 },
			{ before: 'if (at >= startOfToday - 6 * DAY_MS) return { id: "week", label: "This week" };', after: 'if (at >= startOfToday - 6 * DAY_MS) return { id: "week", label: __zhompMenuText("This week") };', count: 1 },
			{ before: 'return { id: "earlier", label: "Earlier" };', after: 'return { id: "earlier", label: __zhompMenuText("Earlier") };', count: 1 },
			{ before: '{ id: "folder", label: "Current folder" }', after: '{ id: "folder", label: __zhompMenuText("Current folder") }', count: 1 },
			{ before: '{ id: "all", label: "All projects" }', after: '{ id: "all", label: __zhompMenuText("All projects") }', count: 1 },
			{ before: '["Folder", session.cwd ? cwdSpans(session.cwd) : undefined]', after: '[__zhompMenuText("Folder"), session.cwd ? cwdSpans(session.cwd) : undefined]', count: 1 },
			{ before: '["Created", created && pickerDate(created)]', after: '[__zhompMenuText("Created"), created && pickerDate(created)]', count: 1 },
			{ before: '["Modified", pickerDate(session.modified)]', after: '[__zhompMenuText("Modified"), pickerDate(session.modified)]', count: 1 },
			{ before: '["Size", formatBytes(session.size)]', after: '[__zhompMenuText("Size"), formatBytes(session.size)]', count: 1 },
			{ before: '["Status", status && [status]]', after: '[__zhompMenuText("Status"), status && [status]]', count: 1 },
			{ before: '["Forked from", forkedFrom]', after: '[__zhompMenuText("Forked from"), forkedFrom]', count: 1 },
			{ before: '{ head: "Conversation" }', after: '{ head: __zhompMenuText("Conversation") }', count: 1 },
			{ before: 'super(options.title ?? "Resume Session")', after: 'super(options.title ?? __zhompMenuText("Resume Session"))', count: 1 },
			{ before: 'this.#title = options.title ?? "Resume Session";', after: 'this.#title = options.title ?? __zhompMenuText("Resume Session");', count: 1 },
			{ before: 'const scopeLabel = this.#scopeLabel ?? (this.#scope === "all" ? "all projects" : "current folder");', after: 'const scopeLabel = this.#scopeLabel ?? (this.#scope === "all" ? __zhompMenuText("all projects") : __zhompMenuText("current folder"));', count: 1 },
			{ before: '"Loading all projects…"', after: '__zhompMenuText("Loading all projects…")', count: 2 },
			{ before: '[span("No sessions found", "muted")]', after: '[span(__zhompMenuText("No sessions found"), "muted")]', count: 1 },
			{ before: '[span("No sessions in current folder. Press ", "muted"), span("tab", "key"), span(" to view all.", "muted")]', after: '[span(__zhompMenuText("No sessions in current folder. Press "), "muted"), span("tab", "key"), span(__zhompMenuText(" to view all."), "muted")]', count: 1 },
			{ before: 'theme.fg("muted", "No sessions found")', after: 'theme.fg("muted", __zhompMenuText("No sessions found"))', count: 1 },
			{ before: 'loading || this.#scope === "all"\n\t\t\t\t? "Search all sessions…"\n\t\t\t\t: folder && !title\n\t\t\t\t\t? `Search sessions in ${folder}…`\n\t\t\t\t\t: "Search sessions…"', after: 'loading || this.#scope === "all"\n\t\t\t\t? __zhompMenuText("Search all sessions…")\n\t\t\t\t: folder && !title\n\t\t\t\t\t? __zhompMenuText("Search sessions in {folder}…", { folder })\n\t\t\t\t\t: __zhompMenuText("Search sessions…")', count: 1 },
			{ before: 'const scopeHint = this.#scope === "all" ? "current folder" : "all projects";', after: 'const scopeHint = this.#scope === "all" ? __zhompMenuText("current folder") : __zhompMenuText("all projects");', count: 1 },
			{ before: '{ keys: ["enter"], label: "select" }', after: '{ keys: ["enter"], label: __zhompMenuText("select") }', count: 1 },
			{ before: 'label: this.#scope === "all" ? "current folder" : "all projects"', after: 'label: this.#scope === "all" ? __zhompMenuText("current folder") : __zhompMenuText("all projects")', count: 1 },
			{ before: 'label: "cancel"', after: 'label: __zhompMenuText("cancel")', count: 1 },
			{ before: 'this.#scope === "all" ? "This folder" : "All projects"', after: 'this.#scope === "all" ? __zhompMenuText("This folder") : __zhompMenuText("All projects")', count: 1 },
			{ before: 'pickerAction("close", "Close", boundKeys("app.interrupt", ["escape"])[0] ?? "escape", { end: true })', after: 'pickerAction("close", __zhompMenuText("Close"), boundKeys("app.interrupt", ["escape"])[0] ?? "escape", { end: true })', count: 1 },
			{ before: 'empty: this.#scope === "all" || !toggle ? "No sessions yet" : "No sessions in this folder yet",', after: 'empty: this.#scope === "all" || !toggle ? __zhompMenuText("No sessions yet") : __zhompMenuText("No sessions in this folder yet"),', count: 1 },
			{ before: 'text: `Delete “${sessionLabel(choice.session)}”? This removes the session file.`,', after: 'text: __zhompMenuText("Delete “{session}”? This removes the session file.", { session: sessionLabel(choice.session) }),', count: 1 },
			{ before: 'label: "Delete",', after: 'label: __zhompMenuText("Delete"),', count: 1 },
		],
		variants: [
			[
				LEGACY_SESSION_RESUME_LABEL,
				{ before: '`[${this.#onDelete ? `${formatKeyHints(["delete", "backspace"])} delete · ` : ""}${formatKeyHint("enter")} select · ${formatKeyHint("tab")} ${scopeHint} · ${cancel} cancel]`', after: '`[${this.#onDelete ? __zhompMenuText("{keys} delete ·", { keys: formatKeyHints(["delete", "backspace"]) }) : ""}${__zhompMenuText("{key} select", { key: formatKeyHint("enter") })} · ${__zhompMenuText("{key} {scope}", { key: formatKeyHint("tab"), scope: scopeHint })} · ${__zhompMenuText("{key} cancel", { key: cancel })}]`' },
				{ before: '{ keys: ["delete", "backspace"], label: "delete" }', after: '{ keys: ["delete", "backspace"], label: __zhompMenuText("delete") }' },
				{ before: 'pickerAction("delete", "Delete", "backspace")', after: 'pickerAction("delete", __zhompMenuText("Delete"), "backspace")' },
			],
			[
				LEGACY_SESSION_RESUME_LABEL,
				{ before: '`[${this.#onDelete ? `${formatKeyHints(["delete", "backspace"])} delete · ` : ""}${this.#onRename ? `${formatKeyHint("f2")} rename · ` : ""}${pinKey ? `${formatKeyHint(pinKey)} ${pin.label} · ` : ""}${formatKeyHint("enter")} select · ${formatKeyHint("tab")} ${scopeHint} · ${cancel} cancel]`', after: '`[${this.#onDelete ? __zhompMenuText("{keys} delete ·", { keys: formatKeyHints(["delete", "backspace"]) }) : ""}${this.#onRename ? `${formatKeyHint("f2")} ${__zhompMenuText("rename")} · ` : ""}${pinKey ? `${formatKeyHint(pinKey)} ${pin.label === "pin" ? __zhompMenuText("pin") : __zhompMenuText("unpin")} · ` : ""}${__zhompMenuText("{key} select", { key: formatKeyHint("enter") })} · ${__zhompMenuText("{key} {scope}", { key: formatKeyHint("tab"), scope: scopeHint })} · ${__zhompMenuText("{key} cancel", { key: cancel })}]`' },
				{ before: 'new OverlayPanel("Rename Session")', after: 'new OverlayPanel(__zhompMenuText("Rename Session"))' },
				{ before: 'this.#showError("Failed to rename session.")', after: 'this.#showError(__zhompMenuText("Failed to rename session."))' },
				{ before: 'label: "Rename session",', after: 'label: __zhompMenuText("Rename session"),' },
				{ before: 'empty: "cancel",', after: 'empty: __zhompMenuText("cancel"),' },
				{ before: 'pickerAction("rename", "Rename", "f2")', after: 'pickerAction("rename", __zhompMenuText("Rename"), "f2")' },
				{ before: 'pickerAction("pin", pin.label === "pin" ? "Pin" : "Unpin", bindingKeys(pin.binding))', after: 'pickerAction("pin", pin.label === "pin" ? __zhompMenuText("Pin") : __zhompMenuText("Unpin"), bindingKeys(pin.binding))' },
				{ before: '{ keys: ["delete", "backspace"], label: "delete" }', after: '{ keys: ["delete", "backspace"], label: __zhompMenuText("delete") }' },
				{ before: 'pickerAction("delete", "Delete", "backspace")', after: 'pickerAction("delete", __zhompMenuText("Delete"), "backspace")' },
			],
			[
				LEGACY_SESSION_RESUME_LABEL,
				...SESSION_SELECTOR_BOUND_DELETE_PATCHES,
			],
			[
				{ before: 'pickerAction("resume", "Resume", "enter", { primary: true })', after: 'pickerAction("resume", __zhompMenuText("Resume"), "enter", { primary: true })' },
				...SESSION_SELECTOR_BOUND_DELETE_PATCHES,
			],
		]
	},
	{
		root: "tui",
		path: "src/overlays/tree-selector.ts",
		patches: [
			{ before: '{ id: "default", label: "Default" }', after: '{ id: "default", label: __zhompMenuText("Default") }', count: 1 },
			{ before: '{ id: "no-tools", label: "No tools" }', after: '{ id: "no-tools", label: __zhompMenuText("No tools") }', count: 1 },
			{ before: '{ id: "user-only", label: "User only" }', after: '{ id: "user-only", label: __zhompMenuText("User only") }', count: 1 },
			{ before: '{ id: "labeled-only", label: "Labeled" }', after: '{ id: "labeled-only", label: __zhompMenuText("Labeled") }', count: 1 },
			{ before: '{ id: "all", label: "All" }', after: '{ id: "all", label: __zhompMenuText("All") }', count: 1 },
			{ before: '`${theme.fg("muted", "Search:")} `', after: '`${theme.fg("muted", __zhompMenuText("Search:"))} `', count: 1 },
			{ before: 'this.searchInput.placeholder = "Type to search"', after: 'this.searchInput.placeholder = __zhompMenuText("Type to search")', count: 1 },
			{ before: 'span("No entries found", "muted")', after: 'span(__zhompMenuText("No entries found"), "muted")', count: 1 },
			{ before: 'span(`No entries match search "${query}". Press `, "muted")', after: 'span(__zhompMenuText(' + JSON.stringify('No entries match search "{query}". Press ') + ', { query }), "muted")', count: 1 },
			{ before: 'span(" to clear the search", "muted")', after: 'span(__zhompMenuText(" to clear the search"), "muted")', count: 1 },
			{ before: 'span(`${total} entries hidden by the current filter ${filterLabel}. Press `, "muted")', after: 'span(__zhompMenuText("{count} entries hidden by the current filter {filter}. Press ", { count: total, filter: filterLabel }), "muted")', count: 1 },
			{ before: 'span(" to show all, ", "muted")', after: 'span(__zhompMenuText(" to show all, "), "muted")', count: 1 },
			{ before: 'span(" for default", "muted")', after: 'span(__zhompMenuText(" for default"), "muted")', count: 1 },
			{ before: 'theme.fg("muted", "No entries found")', after: 'theme.fg("muted", __zhompMenuText("No entries found"))', count: 1 },
			{ before: 'theme.fg("muted", `No entries match search "${this.getSearchQuery()}"`)', after: 'theme.fg("muted", __zhompMenuText(' + JSON.stringify('No entries match search "{query}"') + ', { query: this.getSearchQuery() }))', count: 1 },
			{ before: 'theme.fg("muted", `Press ${formatKeyHint("backspace")} to clear the search`)', after: 'theme.fg("muted", __zhompMenuText("Press {key} to clear the search", { key: formatKeyHint("backspace") }))', count: 1 },
			{ before: 'theme.fg("muted", `${totalCount} entries hidden by the current filter ${filterLabel}`)', after: 'theme.fg("muted", __zhompMenuText("{count} entries hidden by the current filter {filter}", { count: totalCount, filter: filterLabel }))', count: 1 },
			{ before: '`Press ${formatKeyHint("alt+a")} to show all, ${formatKeyHint("alt+d")} for default`', after: '__zhompMenuText("Press {showAll} to show all, {default} for default", { showAll: formatKeyHint("alt+a"), default: formatKeyHint("alt+d") })', count: 1 },
			{ before: 'super("Session Tree")', after: 'super(__zhompMenuText("Session Tree"))', count: 1 },
			{ before: 'title: "Session tree",', after: 'title: __zhompMenuText("Session tree"),', count: 1 },
			{ before: 'noun: "entries",', after: 'noun: __zhompMenuText("entries"),', count: 1 },
			{ before: 'placeholder: "Search entries…",', after: 'placeholder: __zhompMenuText("Search entries…"),', count: 1 },
			{ before: 'pickerAction("label-save", "Save label",', after: 'pickerAction("label-save", __zhompMenuText("Save label"),', count: 1 },
			{ before: '{ ...CLOSE_ACTION, label: "Cancel" }', after: '{ ...CLOSE_ACTION, label: __zhompMenuText("Cancel") }', count: 1 },
			{ before: 'pickerAction("switch", "Switch",', after: 'pickerAction("switch", __zhompMenuText("Switch"),', count: 1 },
			{ before: 'pickerAction("summarize", "Summarize & switch",', after: 'pickerAction("summarize", __zhompMenuText("Summarize & switch"),', count: 1 },
			{ before: 'pickerAction("label", "Label",', after: 'pickerAction("label", __zhompMenuText("Label"),', count: 1 },
			{ before: 'pickerAction("filter", "Filter",', after: 'pickerAction("filter", __zhompMenuText("Filter"),', count: 1 },
			{ before: 'overlayCard("omp.overlay.tree", "Session Tree", children)', after: 'overlayCard("omp.overlay.tree", __zhompMenuText("Session Tree"), children)', count: 1 },
			{ before: '{ keys: ["enter"], label: "switch" }', after: '{ keys: ["enter"], label: __zhompMenuText("switch") }', count: 1 },
			{ before: '{ keys: ["alt+up", "alt+down"], label: "previous/next turn" }', after: '{ keys: ["alt+up", "alt+down"], label: __zhompMenuText("previous/next turn") }', count: 1 },
			{ before: 'actionHint(["app.tree.previousBranch", "app.tree.nextBranch"], "previous/next branch")', after: 'actionHint(["app.tree.previousBranch", "app.tree.nextBranch"], __zhompMenuText("previous/next branch"))', count: 1 },
			{ before: 'actionHint(["tui.select.pageUp", "tui.select.pageDown"], "page")', after: 'actionHint(["tui.select.pageUp", "tui.select.pageDown"], __zhompMenuText("page"))', count: 1 },
			{ before: '{ keys: ["home", "end"], label: "first/last" }', after: '{ keys: ["home", "end"], label: __zhompMenuText("first/last") }', count: 1 },
			{ before: '{ keys: ["shift+enter"], label: "summarize & switch" }', after: '{ keys: ["shift+enter"], label: __zhompMenuText("summarize & switch") }', count: 1 },
			{ before: '{ keys: ["shift+l"], label: "label" }', after: '{ keys: ["shift+l"], label: __zhompMenuText("label") }', count: 1 },
			{ before: '{ keys: ["ctrl+o"], label: "filter" }', after: '{ keys: ["ctrl+o"], label: __zhompMenuText("filter") }', count: 1 },
			{ before: '`${formatKeyHint("enter")}: switch.`', after: '__zhompMenuText("{key}: switch.", { key: formatKeyHint("enter") })', count: 1 },
			{ before: '`${formatKeyHints(["alt+up", "alt+down"])}: previous/next turn.`', after: '__zhompMenuText("{keys}: previous/next turn.", { keys: formatKeyHints(["alt+up", "alt+down"]) })', count: 1 },
			{ before: '`${branchKeys}: previous/next branch.`', after: '__zhompMenuText("{keys}: previous/next branch.", { keys: branchKeys })', count: 1 },
			{ before: '`${editorKeys("tui.select.pageUp", "tui.select.pageDown")} (${formatKeyHints(["left", "right"])}): page.`', after: '__zhompMenuText("{pageKeys} ({leftRight}): page.", { pageKeys: editorKeys("tui.select.pageUp", "tui.select.pageDown"), leftRight: formatKeyHints(["left", "right"]) })', count: 1 },
			{ before: '`${formatKeyHints(["home", "end"])}: first/last item.`', after: '__zhompMenuText("{keys}: first/last item.", { keys: formatKeyHints(["home", "end"]) })', count: 1 },
			{ before: '`${formatKeyHint("shift+enter")}: summarize & switch.`', after: '__zhompMenuText("{key}: summarize & switch.", { key: formatKeyHint("shift+enter") })', count: 1 },
			{ before: '`${formatKeyHint("shift+l")}: label.`', after: '__zhompMenuText("{key}: label.", { key: formatKeyHint("shift+l") })', count: 1 },
			{ before: '`${formatKeyHint("ctrl+o")}: filter.`', after: '__zhompMenuText("{key}: filter.", { key: formatKeyHint("ctrl+o") })', count: 1 },
			{ before: '`${formatKeyHints(["alt+d", "alt+t", "alt+u", "alt+l", "alt+a"])}: filter.`', after: '__zhompMenuText("{keys}: filter.", { keys: formatKeyHints(["alt+d", "alt+t", "alt+u", "alt+l", "alt+a"]) })', count: 1 },
			{ before: '"Type to search",', after: '__zhompMenuText("Type to search"),', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/oauth-selector.ts",
		patches: [
			{ before: 'super(mode === "login" ? "Select provider to login" : "Select provider to logout", "omp.overlay.oauth")', after: 'super(mode === "login" ? __zhompMenuText("Select provider to login") : __zhompMenuText("Select provider to logout"), "omp.overlay.oauth")', count: 1 },
			{ before: 'theme.fg("muted", "Type to search")', after: 'theme.fg("muted", __zhompMenuText("Type to search"))', count: 1 },
			{ before: 'theme.fg("muted", "Search: ")', after: 'theme.fg("muted", __zhompMenuText("Search: "))', count: 1 },
			{ before: '? "No OAuth providers available"\n\t\t\t\t\t\t: "No stored provider credentials to log out"\n\t\t\t\t\t: "No matching providers"', after: '? __zhompMenuText("No OAuth providers available")\n\t\t\t\t\t\t: __zhompMenuText("No stored provider credentials to log out")\n\t\t\t\t\t: __zhompMenuText("No matching providers")', count: 1 },
			{ before: 'login ? "Sign in" : "Sign out"', after: 'login ? __zhompMenuText("Sign in") : __zhompMenuText("Sign out")', count: 2 },
			{ before: 'login ? "Pick a provider" : "Remove stored credentials"', after: 'login ? __zhompMenuText("Pick a provider") : __zhompMenuText("Remove stored credentials")', count: 1 },
			{ before: 'noun: "providers",', after: 'noun: __zhompMenuText("providers"),', count: 1 },
			{ before: 'placeholder: "Search providers…",', after: 'placeholder: __zhompMenuText("Search providers…"),', count: 1 },
			{ before: 'empty: login ? "No OAuth providers available" : "No stored provider credentials to log out",', after: 'empty: login ? __zhompMenuText("No OAuth providers available") : __zhompMenuText("No stored provider credentials to log out"),', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/login-dialog.ts",
		patches: [
			{ before: 'const RETRY_MESSAGE = "Couldn\'t read a code from that. Paste the authorization code or the full redirect URL.";', after: 'const RETRY_MESSAGE = __zhompMenuText("Couldn\'t read a code from that. Paste the authorization code or the full redirect URL.");', count: 1 },
			{ before: 'const BROWSER_WAIT = "Waiting for you to finish in the browser…";', after: 'const BROWSER_WAIT = __zhompMenuText("Waiting for you to finish in the browser…");', count: 1 },
			{ before: 'super(`Login to ${providerName}`, "omp.overlay.login")', after: 'super(__zhompMenuText("Login to {provider}", { provider: providerName }), "omp.overlay.login")', count: 1 },
			{ before: 'const cancel = actionButton("Cancel", "cancel",', after: 'const cancel = actionButton(__zhompMenuText("Cancel"), "cancel",', count: 1 },
			{ before: 'const submit = actionButton("Continue", "submit",', after: 'const submit = actionButton(__zhompMenuText("Continue"), "submit",', count: 1 },
			{ before: 'head: `Sign in to ${this.#providerName}`', after: 'head: __zhompMenuText("Sign in to {provider}", { provider: this.#providerName })', count: 1 },
			{ before: 'span("On this machine  ", "dim")', after: 'span(__zhompMenuText("On this machine  "), "dim")', count: 1 },
			{ before: 'title: "Copy code"', after: 'title: __zhompMenuText("Copy code")', count: 1 },
			{ before: 'title: "Copy the sign-in link"', after: 'title: __zhompMenuText("Copy the sign-in link")', count: 1 },
			{ before: 'title: `Open ${urlPlace(url)} in your browser`,', after: 'title: __zhompMenuText("Open {url} in your browser", { url: urlPlace(url) }),', count: 1 },
			{ before: 'if (auth.device) return "Enter this code on the sign-in page to connect your account.";', after: 'if (auth.device) return __zhompMenuText("Enter this code on the sign-in page to connect your account.");', count: 1 },
			{ before: 'return "Continue in your browser. If it didn\'t open, open or copy the link below.";', after: 'return __zhompMenuText("Continue in your browser. If it didn\'t open, open or copy the link below.");', count: 1 },
		],
		variants: [
			[
				{ before: '[text("Copy")]', after: '[text(__zhompMenuText("Copy"))]', count: 1 },
				{ before: '[text("Open sign-in page"),', after: '[text(__zhompMenuText("Open sign-in page")),', count: 1 },
			],
			[
				{ before: 'actionButton("Copy", "copy",', after: 'actionButton(__zhompMenuText("Copy"), "copy",', count: 1 },
				{ before: 'actionButton("Open sign-in page", "open",', after: 'actionButton(__zhompMenuText("Open sign-in page"), "open",', count: 1 },
			],
		],
	},
	{
		root: "tui",
		path: "src/overlays/logout-account-selector.ts",
		patches: [
			{ before: 'super(`Select ${providerName} account to log out`, "omp.overlay.logout")', after: 'super(__zhompMenuText("Select {provider} account to log out", { provider: providerName }), "omp.overlay.logout")', count: 1 },
			{ before: '"No stored accounts to log out"', after: '__zhompMenuText("No stored accounts to log out")', count: 3 },
			{ before: '`${editorKeys("tui.select.up", "tui.select.down")} select · ${formatKeyHint("enter")} log out account · ${editorKey("tui.select.cancel")} cancel`', after: '__zhompMenuText("{upDown} select · {enter} log out account · {cancel} cancel", { upDown: editorKeys("tui.select.up", "tui.select.down"), enter: formatKeyHint("enter"), cancel: editorKey("tui.select.cancel") })', count: 1 },
			{ before: 'title: `${this.#providerName} accounts`,', after: 'title: __zhompMenuText("{provider} accounts", { provider: this.#providerName }),', count: 1 },
			{ before: 'subtitle: "Pick the account to sign out",', after: 'subtitle: __zhompMenuText("Pick the account to sign out"),', count: 1 },
			{ before: 'noun: "accounts",', after: 'noun: __zhompMenuText("accounts"),', count: 1 },
			{ before: 'pickerAction("confirm", "Sign out",', after: 'pickerAction("confirm", __zhompMenuText("Sign out"),', count: 1 },
			{ before: 'actionHint(["tui.select.up", "tui.select.down"], "select")', after: 'actionHint(["tui.select.up", "tui.select.down"], __zhompMenuText("select"))', count: 1 },
			{ before: '{ keys: ["enter"], label: "log out account" }', after: '{ keys: ["enter"], label: __zhompMenuText("log out account") }', count: 1 },
			{ before: 'actionHint("tui.select.cancel", "cancel")', after: 'actionHint("tui.select.cancel", __zhompMenuText("cancel"))', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/session-account-selector.ts",
		patches: [
			{ before: 'super(`Select a ${providerName} account for this session`, "omp.overlay.session-account")', after: 'super(__zhompMenuText("Select a {provider} account for this session", { provider: providerName }), "omp.overlay.session-account")', count: 1 },
			{ before: 'title: `${providerName} account`,', after: 'title: __zhompMenuText("{provider} account", { provider: providerName }),', count: 1 },
			{ before: 'subtitle: "Pin the account this session sends its requests with",', after: 'subtitle: __zhompMenuText("Pin the account this session sends its requests with"),', count: 1 },
			{ before: 'noun: "accounts",', after: 'noun: __zhompMenuText("accounts"),', count: 1 },
			{ before: 'confirm: "Pin",', after: 'confirm: __zhompMenuText("Pin"),', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/theme-selector.ts",
		patches: [
			{ before: 'super("Theme", "omp.overlay.theme")', after: 'super(__zhompMenuText("Theme"), "omp.overlay.theme")', count: 1 },
			{ before: 'themePickerOptions("Theme", currentTheme)', after: 'themePickerOptions(__zhompMenuText("Theme"), currentTheme)', count: 1 },
			{ before: 'confirm: "Apply",', after: 'confirm: __zhompMenuText("Apply"),', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/plugin-selector.ts",
		patches: [
			{ before: 'super("Plugins", "omp.overlay.plugins")', after: 'super(__zhompMenuText("Plugins"), "omp.overlay.plugins")', count: 1 },
			{ before: 'label: "No plugins available",', after: 'label: __zhompMenuText("No plugins available"),', count: 1 },
			{ before: '? "Add a marketplace first: /marketplace add <source>"\n\t\t\t\t\t\t: "Configured marketplaces have no plugins",', after: '? __zhompMenuText("Add a marketplace first: {command}", { command: "/marketplace add <source>" })\n\t\t\t\t\t\t: __zhompMenuText("Configured marketplaces have no plugins"),', count: 1 },
			{ before: 'title: "Plugins",', after: 'title: __zhompMenuText("Plugins"),', count: 1 },
			{ before: 'noun: "plugins",', after: 'noun: __zhompMenuText("plugins"),', count: 1 },
			{ before: 'confirm: "Install",', after: 'confirm: __zhompMenuText("Install"),', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/plugin-settings.ts",
		patches: [
			{ before: 'const PLUGIN_CONFIGURE: TspPrefsControl = { k: "action", label: "Configure", act: "open" };', after: 'const PLUGIN_CONFIGURE: TspPrefsControl = { k: "action", label: __zhompMenuText("Configure"), act: "open" };', count: 1 },
			{ before: 'super("Plugins", PLUGIN_SETTINGS_ROLE)', after: 'super(__zhompMenuText("Plugins"), PLUGIN_SETTINGS_ROLE)', count: 1 },
			{ before: 'new Text(theme.fg("muted", "No plugins installed"), 0, 0)', after: 'new Text(theme.fg("muted", __zhompMenuText("No plugins installed")), 0, 0)', count: 1 },
			{ before: '"Install npm plugins:        omp plugin install <package>"', after: '__zhompMenuText("Install npm plugins:        {command}", { command: "omp plugin install <package>" })', count: 1 },
			{ before: '"Install marketplace plugins: omp plugin install <name>@<marketplace>"', after: '__zhompMenuText("Install marketplace plugins: {command}", { command: "omp plugin install <name>@<marketplace>" })', count: 1 },
			{ before: '`${editorKey("tui.select.confirm")} to configure · ${editorKey("tui.select.cancel")} to go back`', after: '__zhompMenuText("{confirm} to configure · {cancel} to go back", { confirm: editorKey("tui.select.confirm"), cancel: editorKey("tui.select.cancel") })', count: 1 },
			{ before: '"Plugins installed for you and this project. Configure one to turn it or its features on and off."', after: '__zhompMenuText("Plugins installed for you and this project. Configure one to turn it or its features on and off.")', count: 1 },
			{ before: '"No plugins installed. Install one with omp plugin install <package>, or <name>@<marketplace>."', after: '__zhompMenuText("No plugins installed. Install one with {command}.", { command: "omp plugin install <package>, or <name>@<marketplace>" })', count: 1 },
			{ before: 'title: "Installed",', after: 'title: __zhompMenuText("Installed"),', count: 1 },
			{ before: 'text([span("No plugins installed", "muted")])', after: 'text([span(__zhompMenuText("No plugins installed"), "muted")])', count: 1 },
			{ before: '{ k: "Install npm plugins", v:', after: '{ k: __zhompMenuText("Install npm plugins"), v:', count: 1 },
			{ before: 'k: "Install marketplace plugins",', after: 'k: __zhompMenuText("Install marketplace plugins"),', count: 1 },
			{ before: 'actionHint("tui.select.cancel", "go back")', after: 'actionHint("tui.select.cancel", __zhompMenuText("go back"))', count: 2 },
			{ before: 'actionHint("tui.select.confirm", "configure")', after: 'actionHint("tui.select.confirm", __zhompMenuText("configure"))', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/extensions/extension-dashboard.ts",
		patches: [
			{ before: 'const DASHBOARD_TITLE = "Extension Control Center";', after: 'const DASHBOARD_TITLE = __zhompMenuText("Extension Control Center");', count: 1 },
			{ before: 'noun: "extensions",', after: 'noun: __zhompMenuText("extensions"),', count: 1 },
			{ before: 'placeholder: "Search extensions…",', after: 'placeholder: __zhompMenuText("Search extensions…"),', count: 1 },
			{ before: 'empty: "No extensions found for this provider.",', after: 'empty: __zhompMenuText("No extensions found for this provider."),', count: 1 },
			{ before: 'query ? `${shown} of ${total}` : `${total} extensions`', after: 'query ? __zhompMenuText("{shown} of {total}", { shown, total }) : __zhompMenuText("{count} extensions", { count: total })', count: 1 },
			{ before: '`Close  ${formatTooltipKey(boundKeys("app.interrupt", ["escape"])[0] ?? "escape")}`', after: '__zhompMenuText("Close  {key}", { key: formatTooltipKey(boundKeys("app.interrupt", ["escape"])[0] ?? "escape") })', count: 1 },
			{ before: 'aria: "Close"', after: 'aria: __zhompMenuText("Close")', count: 1 },
			{ before: 'span("Search: ", "muted")', after: 'span(__zhompMenuText("Search: "), "muted")', count: 1 },
			{ before: 'span("type to filter", "dim")', after: 'span(__zhompMenuText("type to filter"), "dim")', count: 1 },
			{ before: 'actionButton(selected?.on === false ? "Enable" : selected ? "Disable" : "Toggle", "toggle",', after: 'actionButton(selected?.on === false ? __zhompMenuText("Enable") : selected ? __zhompMenuText("Disable") : __zhompMenuText("Toggle"), "toggle",', count: 1 },
			{ before: 'title: selected?.blocked ?? (selected ? undefined : "Select an extension"),', after: 'title: selected?.blocked ?? (selected ? undefined : __zhompMenuText("Select an extension")),', count: 1 },
			{ before: 'actionButton(expanded ? "Collapse" : "Expand", "expand",', after: 'actionButton(expanded ? __zhompMenuText("Collapse") : __zhompMenuText("Expand"), "expand",', count: 1 },
			{ before: 'actionButton("Clear search", "clear",', after: 'actionButton(__zhompMenuText("Clear search"), "clear",', count: 1 },
			{ before: 'actionButton("Close", "close",', after: 'actionButton(__zhompMenuText("Close"), "close",', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/history-search.ts",
		patches: [
			{ before: 'const message = this.#tokens.length > 0 ? "No matching history" : "No history yet";', after: 'const message = this.#tokens.length > 0 ? __zhompMenuText("No matching history") : __zhompMenuText("No history yet");', count: 1 },
			{ before: 'super("History", "omp.overlay.history")', after: 'super(__zhompMenuText("History"), "omp.overlay.history")', count: 1 },
			{ before: 'empty: query ? "No matching history" : "No history yet",', after: 'empty: query ? __zhompMenuText("No matching history") : __zhompMenuText("No history yet"),', count: 1 },
			{ before: 'actionHint(["tui.select.up", "tui.select.down"], "navigate")', after: 'actionHint(["tui.select.up", "tui.select.down"], __zhompMenuText("navigate"))', count: 1 },
			{ before: '{ keys: ENTER_KEYS, label: "select" }', after: '{ keys: ENTER_KEYS, label: __zhompMenuText("select") }', count: 1 },
			{ before: 'actionHint("tui.select.cancel", "cancel")', after: 'actionHint("tui.select.cancel", __zhompMenuText("cancel"))', count: 1 },
			{ before: 'placeholder: "Search prompts…",', after: 'placeholder: __zhompMenuText("Search prompts…"),', count: 1 },
			{ before: 'noun: "prompts",', after: 'noun: __zhompMenuText("prompts"),', count: 1 },
			{ before: 'empty: "No history yet",', after: 'empty: __zhompMenuText("No history yet"),', count: 1 },
			{ before: 'pickerAction("insert", "Insert",', after: 'pickerAction("insert", __zhompMenuText("Insert"),', count: 1 },
			{ before: 'pickerAction("close", "Close",', after: 'pickerAction("close", __zhompMenuText("Close"),', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/copy-selector.ts",
		patches: [
			{ before: 'title: this.deps.title ?? "Copy",', after: 'title: this.deps.title ?? __zhompMenuText("Copy"),', count: 1 },
			{ before: '...(this.deps.title ? {} : { subtitle: "Pick what to put on the clipboard" }),', after: '...(this.deps.title ? {} : { subtitle: __zhompMenuText("Pick what to put on the clipboard") }),', count: 1 },
			{ before: 'noun: "turns",', after: 'noun: __zhompMenuText("turns"),', count: 1 },
			{ before: 'empty: "Nothing to copy"', after: 'empty: __zhompMenuText("Nothing to copy")', count: 2 },
			{ before: 'empty: "No blocks"', after: 'empty: __zhompMenuText("No blocks")', count: 1 },
			{ before: 'pickerAction("blocks", "Blocks",', after: 'pickerAction("blocks", __zhompMenuText("Blocks"),', count: 1 },
			{ before: 'pickerAction("open-link", "Open link",', after: 'pickerAction("open-link", __zhompMenuText("Open link"),', count: 1 },
			{ before: 'pickerAction("earlier", "Earlier turns",', after: 'pickerAction("earlier", __zhompMenuText("Earlier turns"),', count: 1 },
			{ before: 'label: "Back"', after: 'label: __zhompMenuText("Back")', count: 1 },
			{ before: '{ keys: ["left", ...(cancel?.keys ?? [])], label: "back" }', after: '{ keys: ["left", ...(cancel?.keys ?? [])], label: __zhompMenuText("back") }', count: 1 },
			{ before: '{ keys: ["o"], label: "open" }', after: '{ keys: ["o"], label: __zhompMenuText("open") }', count: 1 },
			{ before: '{ keys: ["right"], label: "blocks" }', after: '{ keys: ["right"], label: __zhompMenuText("blocks") }', count: 1 },
			{ before: '{ keys: ["a"], label: "earlier turns" }', after: '{ keys: ["a"], label: __zhompMenuText("earlier turns") }', count: 1 },
			{ before: 'span("Copy", "strong")', after: 'span(__zhompMenuText("Copy"), "strong")', count: 1 },
			{ before: 'span(`${theme.sep.dot}pick what to put on the clipboard`, "dim")', after: 'span(`${theme.sep.dot}${__zhompMenuText("pick what to put on the clipboard")}`, "dim")', count: 1 },
			{ before: 'theme.bold("Copy")', after: 'theme.bold(__zhompMenuText("Copy"))', count: 1 },
			{ before: 'theme.fg("dim", "pick what to put on the clipboard")', after: 'theme.fg("dim", __zhompMenuText("pick what to put on the clipboard"))', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/rewind-selector.ts",
		patches: [
			{ before: 'span("load earlier turns", "muted")', after: 'span(__zhompMenuText("load earlier turns"), "muted")', count: 1 },
			{ before: '`${theme.fg("accent", "filter:")} `', after: '`${theme.fg("accent", __zhompMenuText("filter:"))} `', count: 1 },
			{ before: 'input.placeholder = "words…"', after: 'input.placeholder = __zhompMenuText("words…")', count: 1 },
			{ before: 'span(`No turns match "${filter}"`, "muted")', after: 'span(__zhompMenuText(' + JSON.stringify('No turns match "{filter}"') + ', { filter }), "muted")', count: 1 },
			{ before: 'target.isUserTurn ? "Rewind to here" : "Continue from here"', after: 'target.isUserTurn ? __zhompMenuText("Rewind to here") : __zhompMenuText("Continue from here")', count: 1 },
			{ before: '`${theme.sep.dot}the prompt returns to the editor`', after: '`${theme.sep.dot}${__zhompMenuText("the prompt returns to the editor")}`', count: 1 },
			{ before: 'below > 0\n\t\t\t\t\t? `${theme.sep.dot}${below} turn${below === 1 ? "" : "s"} below dropped`\n\t\t\t\t\t: `${theme.sep.dot}nothing below to drop`', after: 'below > 0\n\t\t\t\t\t? below === 1\n\t\t\t\t\t\t? __zhompMenuText("{dot}{count} turn below dropped", { dot: theme.sep.dot, count: below })\n\t\t\t\t\t\t: __zhompMenuText("{dot}{count} turns below dropped", { dot: theme.sep.dot, count: below })\n\t\t\t\t\t: __zhompMenuText("{dot}nothing below to drop", { dot: theme.sep.dot })', count: 1 },
			{ before: 'span("Rewind", "strong")', after: 'span(__zhompMenuText("Rewind"), "strong")', count: 1 },
			{ before: 'actionHint(["tui.select.up", "tui.select.down"], "step")', after: 'actionHint(["tui.select.up", "tui.select.down"], __zhompMenuText("step"))', count: 1 },
			{ before: 'actionButton("Rewind here", "rewind",', after: 'actionButton(__zhompMenuText("Rewind here"), "rewind",', count: 1 },
			{ before: 'label: columns.length > 0 ? "branches" : "user turns"', after: 'label: columns.length > 0 ? __zhompMenuText("branches") : __zhompMenuText("user turns")', count: 1 },
			{ before: 'const lateral = columns.length > 0 ? `${leftRight} branches` : `${leftRight} user turns`;', after: 'const lateral = columns.length > 0 ? __zhompMenuText("{keys} branches", { keys: leftRight }) : __zhompMenuText("{keys} user turns", { keys: leftRight });', count: 1 },
			{ before: '{ keys: ["f"], label: "filter" }', after: '{ keys: ["f"], label: __zhompMenuText("filter") }', count: 1 },
			{ before: '{ keys: ["a"], label: "earlier turns" }', after: '{ keys: ["a"], label: __zhompMenuText("earlier turns") }', count: 1 },
			{ before: 'actionButton("Cancel", "cancel",', after: 'actionButton(__zhompMenuText("Cancel"), "cancel",', count: 1 },
			{ before: 'span("no matches", "error")', after: 'span(__zhompMenuText("no matches"), "error")', count: 1 },
			{ before: '{ keys: ["left", "right"], label: "user turns" }', after: '{ keys: ["left", "right"], label: __zhompMenuText("user turns") }', count: 1 },
			{ before: 'actionButton("Show all", "cancel",', after: 'actionButton(__zhompMenuText("Show all"), "cancel",', count: 1 },
			{ before: '`${upDown} step  ${lateral}  ${formatKeyHint("f")} filter  ${formatKeyHint("enter")} rewind  ${this.#truncated ? `${formatKeyHint("a")} earlier turns  ` : ""}${expandKeyHint()} expand  ${editorKey("tui.select.cancel")} cancel`', after: '__zhompMenuText("{upDown} step  {lateral}  {filterKey} filter  {enter} rewind  {earlier}{expand} expand  {cancel} cancel", { upDown, lateral, filterKey: formatKeyHint("f"), enter: formatKeyHint("enter"), earlier: this.#truncated ? __zhompMenuText("{key} earlier turns  ", { key: formatKeyHint("a") }) : "", expand: expandKeyHint(), cancel: editorKey("tui.select.cancel") })', count: 1 },
			{ before: 'return `${theme.icon.rewind} ${theme.bold("Rewind")}${theme.sep.dot}${theme.fg("dim", "pick the point to continue from")}`;', after: 'return `${theme.icon.rewind} ${theme.bold(__zhompMenuText("Rewind"))}${theme.sep.dot}${theme.fg("dim", __zhompMenuText("pick the point to continue from"))}`;', count: 1 },
			{ before: '`  No items match "${query}"`', after: '`  ${__zhompMenuText(' + JSON.stringify('No items match "{query}"') + ', { query })}`', count: 1 },
			{ before: 'theme.fg("error", "no matches")', after: 'theme.fg("error", __zhompMenuText("no matches"))', count: 1 },
			{ before: '`${upDown} step  ${formatKeyHints(["left", "right"])} user turns  ${formatKeyHint("enter")} rewind  ${editorKey("tui.select.cancel")} show all`', after: '__zhompMenuText("{upDown} step  {leftRight} user turns  {enter} rewind  {cancel} show all", { upDown, leftRight: formatKeyHints(["left", "right"]), enter: formatKeyHint("enter"), cancel: editorKey("tui.select.cancel") })', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/reset-usage-selector.ts",
		patches: [
			{ before: 'super("Spend a saved rate-limit reset", "omp.overlay.reset-usage")', after: 'super(__zhompMenuText("Spend a saved rate-limit reset"), "omp.overlay.reset-usage")', count: 1 },
			{ before: '"No provider accounts with saved resets"', after: '__zhompMenuText("No provider accounts with saved resets")', count: 3 },
			{ before: '`${editorKeys("tui.select.up", "tui.select.down")} select · ${formatKeyHint("enter")} spend a reset · ${editorKey("tui.select.cancel")} cancel`', after: '__zhompMenuText("{upDown} select · {enter} spend a reset · {cancel} cancel", { upDown: editorKeys("tui.select.up", "tui.select.down"), enter: formatKeyHint("enter"), cancel: editorKey("tui.select.cancel") })', count: 1 },
			{ before: 'actionHint(["tui.select.up", "tui.select.down"], "select")', after: 'actionHint(["tui.select.up", "tui.select.down"], __zhompMenuText("select"))', count: 1 },
			{ before: '{ keys: ["enter"], label: "spend a reset" }', after: '{ keys: ["enter"], label: __zhompMenuText("spend a reset") }', count: 1 },
			{ before: 'actionHint("tui.select.cancel", "cancel")', after: 'actionHint("tui.select.cancel", __zhompMenuText("cancel"))', count: 1 },
			{ before: 'let subtitle: TspPickerProps["subtitle"] = "Spend a saved reset to refresh an account\'s rate limit now";', after: 'let subtitle: TspPickerProps["subtitle"] = __zhompMenuText("Spend a saved reset to refresh an account\'s rate limit now");', count: 1 },
			{ before: 'confirm = { text: `Spend ${subject} on ${oneLine(pending.label)}?`, act: "confirm", label: "Spend" };', after: 'confirm = { text: __zhompMenuText("Spend {subject} on {account}?", { subject, account: oneLine(pending.label) }), act: "confirm", label: __zhompMenuText("Spend") };', count: 1 },
			{ before: 'title: "Rate-limit resets",', after: 'title: __zhompMenuText("Rate-limit resets"),', count: 1 },
			{ before: 'noun: "accounts",', after: 'noun: __zhompMenuText("accounts"),', count: 1 },
			{ before: 'pickerAction("confirm", "Spend reset",', after: 'pickerAction("confirm", __zhompMenuText("Spend reset"),', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/queue-mode-selector.ts",
		patches: [
			{ before: 'super("Queue Mode", "omp.overlay.queue-mode")', after: 'super(__zhompMenuText("Queue Mode"), "omp.overlay.queue-mode")', count: 1 },
			{ before: 'title: "Queue mode",', after: 'title: __zhompMenuText("Queue mode"),', count: 1 },
			{ before: 'subtitle: "How messages you send while omp works are delivered",', after: 'subtitle: __zhompMenuText("How messages you send while omp works are delivered"),', count: 1 },
			{ before: 'label: "One at a time",', after: 'label: __zhompMenuText("One at a time"),', count: 1 },
			{ before: 'detail: "Each queued message gets its own turn",', after: 'detail: __zhompMenuText("Each queued message gets its own turn"),', count: 1 },
			{ before: 'badges: [{ text: "recommended" }]', after: 'badges: [{ text: __zhompMenuText("recommended") }]', count: 1 },
			{ before: '{ label: "All at once", detail: "Queued messages are sent together in one turn" }', after: '{ label: __zhompMenuText("All at once"), detail: __zhompMenuText("Queued messages are sent together in one turn") }', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/overlays/show-images-selector.ts",
		patches: [
			{ before: 'super("Show Images", "omp.overlay.show-images")', after: 'super(__zhompMenuText("Show Images"), "omp.overlay.show-images")', count: 1 },
			{ before: 'description: "Show images inline in terminal"', after: 'description: __zhompMenuText("Show images inline in terminal")', count: 1 },
			{ before: 'description: "Show text placeholder instead"', after: 'description: __zhompMenuText("Show text placeholder instead")', count: 1 },
			{ before: 'title: "Show images",', after: 'title: __zhompMenuText("Show images"),', count: 1 },
			{ before: 'label: "Yes",', after: 'label: __zhompMenuText("Yes"),', count: 1 },
			{ before: 'label: "No",', after: 'label: __zhompMenuText("No"),', count: 1 },
		]
	},
	{
		root: "agent",
		path: "src/debug/index.ts",
		patches: [
			{ before: 'super("Debug Tools")', after: 'super(__zhompMenuText("Debug Tools"))', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/hotkeys-markdown.ts",
		patches: [
			{ before: 'action: "Delete char forward (with draft) / exit (empty prompt)"', after: 'action: __zhompMenuText("Delete char forward (with draft) / exit (empty prompt)")', count: 1 },
			{ before: 'action: "Exit",', after: 'action: __zhompMenuText("Exit"),', count: 1 },
			{ before: 'title: "Navigation",', after: 'title: __zhompMenuText("Navigation"),', count: 1 },
			{ before: 'action: `Move cursor / browse history (${formatKeyHint("up")} when empty)`,', after: 'action: __zhompMenuText("Move cursor / browse history ({up} when empty)", { up: formatKeyHint("up") }),', count: 1 },
			{ before: 'action: "Move by word"', after: 'action: __zhompMenuText("Move by word")', count: 1 },
			{ before: 'action: "Start of line"', after: 'action: __zhompMenuText("Start of line")', count: 1 },
			{ before: 'action: "End of line"', after: 'action: __zhompMenuText("End of line")', count: 1 },
			{ before: 'title: "Editing",', after: 'title: __zhompMenuText("Editing"),', count: 1 },
			{ before: 'action: "Send message"', after: 'action: __zhompMenuText("Send message")', count: 1 },
			{ before: 'action: "New line"', after: 'action: __zhompMenuText("New line")', count: 1 },
			{ before: 'action: "Delete word backwards"', after: 'action: __zhompMenuText("Delete word backwards")', count: 1 },
			{ before: 'action: "Delete to start of line"', after: 'action: __zhompMenuText("Delete to start of line")', count: 1 },
			{ before: 'action: "Delete to end of line"', after: 'action: __zhompMenuText("Delete to end of line")', count: 1 },
			{ before: 'action: "Copy current line"', after: 'action: __zhompMenuText("Copy current line")', count: 1 },
			{ before: 'action: "Copy whole prompt"', after: 'action: __zhompMenuText("Copy whole prompt")', count: 1 },
			{ before: 'title: "Other",', after: 'title: __zhompMenuText("Other"),', count: 1 },
			{ before: 'action: "Path completion / accept autocomplete"', after: 'action: __zhompMenuText("Path completion / accept autocomplete")', count: 1 },
			{ before: 'action: "Cancel autocomplete / interrupt active work"', after: 'action: __zhompMenuText("Cancel autocomplete / interrupt active work")', count: 1 },
			{ before: 'action: "Clear editor (first) / exit (second)"', after: 'action: __zhompMenuText("Clear editor (first) / exit (second)")', count: 1 },
			{ before: 'action: "Suspend to background"', after: 'action: __zhompMenuText("Suspend to background")', count: 1 },
			{ before: 'action: "Reset terminal display"', after: 'action: __zhompMenuText("Reset terminal display")', count: 1 },
			{ before: 'action: "Cycle thinking level"', after: 'action: __zhompMenuText("Cycle thinking level")', count: 1 },
			{ before: 'action: "Cycle role models (slow/default/smol)"', after: 'action: __zhompMenuText("Cycle role models (slow/default/smol)")', count: 1 },
			{ before: 'action: "Cycle role models (backward)"', after: 'action: __zhompMenuText("Cycle role models (backward)")', count: 1 },
			{ before: 'action: "Select model (temporary)"', after: 'action: __zhompMenuText("Select model (temporary)")', count: 1 },
			{ before: 'action: "Select model (set roles)"', after: 'action: __zhompMenuText("Select model (set roles)")', count: 1 },
			{ before: 'action: "Toggle plan mode"', after: 'action: __zhompMenuText("Toggle plan mode")', count: 1 },
			{ before: 'action: "Search prompt history"', after: 'action: __zhompMenuText("Search prompt history")', count: 1 },
			{ before: 'action: "Toggle tool output expansion"', after: 'action: __zhompMenuText("Toggle tool output expansion")', count: 1 },
			{ before: 'action: "Toggle tool activity visibility"', after: 'action: __zhompMenuText("Toggle tool activity visibility")', count: 1 },
			{ before: 'action: "Hide/show a pending ask question"', after: 'action: __zhompMenuText("Hide/show a pending ask question")', count: 1 },
			{ before: 'action: "Approve a pending tool call"', after: 'action: __zhompMenuText("Approve a pending tool call")', count: 1 },
			{ before: 'action: "Toggle thinking block visibility"', after: 'action: __zhompMenuText("Toggle thinking block visibility")', count: 1 },
			{ before: 'action: "Edit message in external editor"', after: 'action: __zhompMenuText("Edit message in external editor")', count: 1 },
			{ before: 'action: "Retry last failed assistant turn"', after: 'action: __zhompMenuText("Retry last failed assistant turn")', count: 1 },
			{ before: 'action: "Paste image or text from clipboard"', after: 'action: __zhompMenuText("Paste image or text from clipboard")', count: 1 },
			{ before: '? "Speech-to-text (push-to-talk): hold to record, release to transcribe"\n\t\t\t\t\t\t\t: "Speech-to-text (push-to-talk) (disabled)",', after: '? __zhompMenuText("Speech-to-text (push-to-talk): hold to record, release to transcribe")\n\t\t\t\t\t\t\t: __zhompMenuText("Speech-to-text (push-to-talk) (disabled)"),', count: 1 },
			{ before: '{ text: "Hold " }', after: '{ text: __zhompMenuText("Hold ") }', count: 1 },
			{ before: 'action: "Start/stop live voice mode (/live)"', after: 'action: __zhompMenuText("Start/stop live voice mode (/live)")', count: 1 },
			{ before: '{ text: " (empty editor)" }', after: '{ text: __zhompMenuText(" (empty editor)") }', count: 1 },
			{ before: 'action: "Open the agent hub"', after: 'action: __zhompMenuText("Open the agent hub")', count: 1 },
			{ before: 'action: "GitHub issue/PR reference (e.g. `#3164` → `pr://`/`issue://`)"', after: 'action: __zhompMenuText("GitHub issue/PR reference (e.g. `#3164` → `pr://`/`issue://`)")', count: 1 },
			{ before: 'action: "Prompt actions (copy / undo / move cursor)"', after: 'action: __zhompMenuText("Prompt actions (copy / undo / move cursor)")', count: 1 },
			{ before: 'action: "Slash commands"', after: 'action: __zhompMenuText("Slash commands")', count: 1 },
			{ before: 'action: "Run bash command"', after: 'action: __zhompMenuText("Run bash command")', count: 1 },
			{ before: 'action: "Run bash command (excluded from context)"', after: 'action: __zhompMenuText("Run bash command (excluded from context)")', count: 1 },
			{ before: 'action: "Run Python in shared kernel"', after: 'action: __zhompMenuText("Run Python in shared kernel")', count: 1 },
			{ before: 'action: "Run Python (excluded from context)"', after: 'action: __zhompMenuText("Run Python (excluded from context)")', count: 1 },
			{ before: 'lines.push(`**${group.title}**`, "| Key | Action |", "|-----|--------|");', after: 'lines.push(`**${group.title}**`, `| ${__zhompMenuText("Key")} | ${__zhompMenuText("Action")} |`, "|-----|--------|");', count: 1 },
			{ before: 'head: "Keyboard shortcuts"', after: 'head: __zhompMenuText("Keyboard shortcuts")', count: 1 },
			{ before: '{ id: "keys", head: "Key" }', after: '{ id: "keys", head: __zhompMenuText("Key") }', count: 1 },
			{ before: '{ id: "action", head: "Action", grow: 1 }', after: '{ id: "action", head: __zhompMenuText("Action"), grow: 1 }', count: 1 },
			{ before: 'actionButton("Close", "close",', after: 'actionButton(__zhompMenuText("Close"), "close",', count: 1 },
		]
	},
	{
		root: "tui",
		path: "src/apps/git/help.ts",
		patches: [
			{ before: 'title: "Move",', after: 'title: __zhompMenuText("Move"),', count: 1 },
			{ before: 'label: "Move the selection"', after: 'label: __zhompMenuText("Move the selection")', count: 1 },
			{ before: 'label: "Fold or unfold a folder or section"', after: 'label: __zhompMenuText("Fold or unfold a folder or section")', count: 1 },
			{ before: 'label: "Open the file in the diff"', after: 'label: __zhompMenuText("Open the file in the diff")', count: 1 },
			{ before: 'label: "Switch between the diff and the changes"', after: 'label: __zhompMenuText("Switch between the diff and the changes")', count: 1 },
			{ before: 'label: "Next or previous file"', after: 'label: __zhompMenuText("Next or previous file")', count: 1 },
			{ before: 'label: "Next or previous change"', after: 'label: __zhompMenuText("Next or previous change")', count: 1 },
			{ before: 'label: "First or last row"', after: 'label: __zhompMenuText("First or last row")', count: 1 },
			{ before: 'title: "Stage",', after: 'title: __zhompMenuText("Stage"),', count: 1 },
			{ before: 'label: "Stage or unstage the row"', after: 'label: __zhompMenuText("Stage or unstage the row")', count: 1 },
			{ before: 'label: "Stage or unstage (the hunk or selected lines in the diff)"', after: 'label: __zhompMenuText("Stage or unstage (the hunk or selected lines in the diff)")', count: 1 },
			{ before: 'label: "Select lines in the diff"', after: 'label: __zhompMenuText("Select lines in the diff")', count: 1 },
			{ before: 'label: "Discard the hunk or selected lines (press twice)"', after: 'label: __zhompMenuText("Discard the hunk or selected lines (press twice)")', count: 1 },
			{ before: 'label: "Discard the file or folder (press twice)"', after: 'label: __zhompMenuText("Discard the file or folder (press twice)")', count: 1 },
			{ before: 'title: "View",', after: 'title: __zhompMenuText("View"),', count: 1 },
			{ before: 'label: "Cycle the diff view"', after: 'label: __zhompMenuText("Cycle the diff view")', count: 1 },
			{ before: 'label: "File, split, inline or hunk view"', after: 'label: __zhompMenuText("File, split, inline or hunk view")', count: 1 },
			{ before: 'label: "Wrap long lines"', after: 'label: __zhompMenuText("Wrap long lines")', count: 1 },
			{ before: 'label: "Ignore whitespace, then formatting"', after: 'label: __zhompMenuText("Ignore whitespace, then formatting")', count: 1 },
			{ before: 'label: "Paths or folder tree"', after: 'label: __zhompMenuText("Paths or folder tree")', count: 1 },
			{ before: 'label: "Refresh"', after: 'label: __zhompMenuText("Refresh")', count: 1 },
			{ before: 'title: "Commit",', after: 'title: __zhompMenuText("Commit"),', count: 1 },
			{ before: 'label: "Write the commit message (empty: generate one)"', after: 'label: __zhompMenuText("Write the commit message (empty: generate one)")', count: 1 },
			{ before: 'label: "Leave the field"', after: 'label: __zhompMenuText("Leave the field")', count: 1 },
			{ before: 'label: "Quit"', after: 'label: __zhompMenuText("Quit")', count: 1 },
			{ before: 'head: "Keyboard shortcuts"', after: 'head: __zhompMenuText("Keyboard shortcuts")', count: 1 },
			{ before: '{ id: "keys", head: "Keys" }', after: '{ id: "keys", head: __zhompMenuText("Keys") }', count: 1 },
			{ before: '{ id: "does", head: "Action", grow: 1 }', after: '{ id: "does", head: __zhompMenuText("Action"), grow: 1 }', count: 1 },
			{ before: 'theme.bold("Keyboard shortcuts")', after: 'theme.bold(__zhompMenuText("Keyboard shortcuts"))', count: 1 },
			{ before: '`${formatKeyHint("escape")} close`', after: '__zhompMenuText("{key} close", { key: formatKeyHint("escape") })', count: 1 },
			{ before: 'actionButton("Close", "close",', after: 'actionButton(__zhompMenuText("Close"), "close",', count: 1 },
		]
	},
];

const PRE_1947_CURRENT_MENU_MODULES = CURRENT_MENU_MODULES.filter(module =>
	module.path !== "src/slash-commands/builtin-session.ts" &&
	module.path !== "src/session/scheduled-prompts.ts");

/** Select the application UI layout belonging to the validated host version. */
export function getMenuModules(version: string): readonly MenuModule[] {
	if (Bun.semver.satisfies(version, ">=19.4.7")) return CURRENT_MENU_MODULES;
	return Bun.semver.satisfies(version, ">=19.2.0") ? PRE_1947_CURRENT_MENU_MODULES : MENU_MODULES;
}

export { MENU_TEXT_KEYS } from "./menu-text";
