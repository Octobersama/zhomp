import { deepStrictEqual, equal, ok } from "node:assert/strict";
import type { CurrentUiFixture, CurrentUiNode, CurrentUiRender } from "./current-ui-fixtures";

interface AskQuestion {
	id: string;
	question: string;
	header?: string;
	options: { label: string; description?: string; preview?: string }[];
	multi?: boolean;
	recommended?: number;
}
interface AskAnswer {
	id: string;
	question: string;
	options: string[];
	selectedOptions: string[];
	customInput?: string;
	note?: string;
	noteOption?: string;
}
interface AskModel {
	questions: AskQuestion[];
	states: { customInput?: string; selected: Set<string> }[];
	pick(question: number, option: number): void;
	openAt(question: number): void;
	touch(): void;
	results(): AskAnswer[];
	foldSummary(index: number): { kind: string; text?: string };
}
interface AskApi {
	AskDialogModel: new (questions: AskQuestion[], callbacks: {
		onSubmit(value: { kind: string; results: AskAnswer[] }): void;
		onCancel(): void;
		onPrompt(prompt: { title: string; question: string }, prefill?: string): Promise<string | undefined>;
	}, options: Record<string, unknown>) => AskModel;
	AskDialog(props: { model: AskModel }): unknown;
	displayLabels(question: AskQuestion): string[];
}
interface FormModel {
	active: { set(value: number | "submit"): void };
	open(index: number): void;
	paste(text: string): void;
	data(): Record<string, unknown>;
	error(index: number): string | undefined;
	errorCount(): number;
	progress(): string | undefined;
}
interface FormModelApi {
	HtmlFormModel: new (form: unknown, callbacks: {
		onSubmit(data: Record<string, unknown>, notes: readonly unknown[]): void;
		onCancel(): void;
	}, options?: Record<string, unknown>) => FormModel;
}
interface FormApi {
	HtmlFormDialog(props: { model: FormModel; title?: string }): unknown;
}
interface SelectCardApi {
	SelectCard(props: {
		title: string;
		items: readonly { value: string; label: string; description?: string }[];
		maxVisible: number;
		onPick(value: string): void;
		onCancel(): void;
	}): unknown;
}
interface SelectApi {
	SelectSheet(props: {
		title: string;
		items: readonly { id: string; label: string }[];
		confirmLabel?: string;
		noun?: string;
		onPick(id: string): void;
		onCancel(): void;
	}): unknown;
}
interface HookApi {
	HookSelector(props: {
		title: string;
		options: readonly (string | { label: string; description?: string; displayLabel?: string })[];
		onSelect(label: string): void;
		onCancel(): void;
		inline?: boolean;
		maxVisible?: number;
	}): unknown;
}
interface InputApi {
	HookInput(props: { title: string; placeholder?: string; onSubmit(value: string): void; onCancel(): void }): unknown;
	HookEditor(props: {
		title: string;
		prefill?: string;
		options?: { promptStyle?: boolean; question?: string };
		onSubmit(value: string): void;
		onCancel(value: string): void;
	}): unknown;
}
interface ApprovalApi {
	ApprovalDialog(props: {
		prompt: string;
		options: {
			fullPrompt?: string;
			grants?: readonly { label: string; alwaysLabel: string }[];
			session?: { label: string };
			now(): number;
		};
		onApprove(choice: unknown): void;
		onDeny(): void;
	}): unknown;
}
interface Scene {
	id: string;
	title: string;
	subtitle: string;
	step: string;
}
interface WizardApi {
	readonly DISSOLVE_MS: number;
	SetupWizard(props: {
		host: Record<string, unknown>;
		scenes: readonly Scene[];
		version: string;
		now(): number;
		rows(): number;
		onDone(): void;
		ref(model: { skipSplash(): void; exit(): void; finish(): void }): void;
	}): unknown;
}
interface WelcomeApi {
	Welcome(props: {
		version(): string;
		update(): { phase: string; version: string };
		tip(): string;
		keys(): { preset: string; platform: string };
		introStart(): null;
	}): unknown;
}
interface TipsApi {
	tipPool?(tern: boolean): string[];
	tipText(tip: string, style: { preset: string; platform: string }): unknown;
	pickTip?(tips: readonly string[], roll: number): string;
	welcomeTip?(options: { nagRoll: number; tipRoll: number; preset: string; tern: boolean }): string | undefined;
	isNewTip?(tip: string): boolean;
}

/** Only text-bearing span values, not IDs, roles, action names or arbitrary object strings. */
function valueText(value: unknown): string {
	if (typeof value === "string") return value;
	if (Array.isArray(value)) return value.map(valueText).join("");
	if (value !== null && typeof value === "object" && "t" in value && typeof value.t === "string") return value.t;
	return "";
}

function nodeText(node: CurrentUiNode): string {
	const props = node.props();
	return valueText(props.text ?? props.spans ?? props.label) + node.children().map(nodeText).join("");
}

function role(surface: CurrentUiRender, name: string): CurrentUiNode {
	const node = surface.nodes().find(candidate => candidate.props().role === name);
	ok(node, `Missing real current UI node ${name}`);
	return node;
}

function action(surface: CurrentUiRender, name: string): CurrentUiNode {
	const node = surface.nodes().find(candidate => {
		const actions = candidate.props().actions;
		return actions !== null && typeof actions === "object" && "click" in actions && actions.click === name;
	});
	ok(node, `Missing current UI action ${name}`);
	return node;
}

/** Actual 19.3 JSX/state consumption; the unified probe owns setup, preload and process execution. */
export async function assertCurrentDialogSurface(
	fixture: CurrentUiFixture,
	translated: boolean,
	dictionary: Readonly<Record<string, string>>,
): Promise<string[]> {
	const expected = (source: string, values: Readonly<Record<string, string | number>> = {}): string => {
		let text = translated ? (dictionary[source] ?? source) : source;
		for (const [key, value] of Object.entries(values)) text = text.replaceAll(`{${key}}`, String(value));
		return text;
	};
	const [ask, parser, formModels, forms, approvals, hooks, inputs, selects, selectCard, wizard, updates, glyph, themes, models, signIn, welcome, tips] = await Promise.all([
		fixture.loadModule("src/ui/overlays/panels/ask-dialog.tsx") as Promise<AskApi>,
		fixture.loadModule("src/tools/html-form/parse.ts") as Promise<{ parseHtmlForm(source: string): unknown }>,
		fixture.loadModule("src/ui/forms/html-form/model.ts") as Promise<FormModelApi>,
		fixture.loadModule("src/ui/forms/html-form/html-form.tsx") as Promise<FormApi>,
		fixture.loadModule("src/ui/overlays/panels/approval-dialog.tsx") as Promise<ApprovalApi>,
		fixture.loadModule("src/ui/overlays/pickers/hook-selector.tsx") as Promise<HookApi>,
		fixture.loadModule("src/ui/overlays/panels/hook-dialogs.tsx") as Promise<InputApi>,
		fixture.loadModule("src/ui/overlays/pickers/select-sheet.tsx") as Promise<SelectApi>,
		fixture.loadModule("src/ui/overlays/panels/select-card.tsx") as Promise<SelectCardApi>,
		fixture.loadModule("src/ui/setup/wizard.tsx") as Promise<WizardApi>,
		fixture.loadModule("src/ui/setup/scenes/updates.tsx") as Promise<{ updatesScene: Scene }>,
		fixture.loadModule("src/ui/setup/scenes/glyph.tsx") as Promise<{ glyphScene: Scene }>,
		fixture.loadModule("src/ui/setup/scenes/theme.tsx") as Promise<{ themeScene: Scene }>,
		fixture.loadModule("src/ui/setup/scenes/model.tsx") as Promise<{ modelScene: Scene }>,
		fixture.loadModule("src/ui/setup/scenes/sign-in.tsx") as Promise<{ signInScene: Scene }>,
		fixture.loadModule("src/ui/welcome/welcome.tsx") as Promise<WelcomeApi>,
		fixture.loadModule("src/ui/welcome/tips.ts") as Promise<TipsApi>,
	]);

	const question: AskQuestion = {
		id: "canonical-question",
		question: "Submit",
		header: "Cancel",
		options: [{ label: "Submit", description: "Cancel", preview: "Remember across sessions" }, { label: "Other…" }],
		recommended: 0,
	};
	const askResult: { value?: { kind: string; results: AskAnswer[] } } = {};
	const promptResult: { value?: { title: string; question: string } } = {};
	const askModel = new ask.AskDialogModel([question, { ...question, id: "second", recommended: undefined }], {
		onSubmit: value => { askResult.value = value; },
		onCancel() {},
		async onPrompt(prompt) { promptResult.value = prompt; return "Literal user note"; },
	}, {});
	const askSurface = fixture.render(() => ask.AskDialog({ model: askModel }));
	try {
		equal(nodeText(role(askSurface, "omp.ask.card.tag")), translated ? expected("Ask") : "ask");
		equal(role(askSurface, "omp.ask.question").props().text, "Submit", "Ask prompt is caller-owned");
		equal(nodeText(role(askSurface, "omp.ask.header")), "Cancel", "Ask header is caller-owned");
		const recommended = role(askSurface, "omp.ask.option").props();
		equal(valueText(recommended.label), "Submit", "Native answer strips only the generated recommendation badge");
		equal(valueText(recommended.value), expected("Recommended"));
		ok(askSurface.text.includes(`Submit${expected(" (Recommended)")}`), "Terminal recommendation badge translates");
		equal(valueText(role(askSurface, "omp.ask.other").props().label), expected("Other…"));
		equal(nodeText(action(askSurface, "submit")), expected("Submit"));
		askSurface.key(role(askSurface, "omp.ask.card"), "n", "n");
		await Promise.resolve();
		await Promise.resolve();
		ok(promptResult.value);
		equal(promptResult.value.question, "Submit", "The note editor receives the original question");
		equal(promptResult.value.title, expected("Note for {option}", { option: `Submit${expected(" (Recommended)")}` }));
		askModel.pick(0, 0);
		askModel.states[1]!.customInput = "Submit / Cancel";
		askModel.touch();
		ok(askSurface.text.includes(expected("{answered} of {total} answered", { answered: 2, total: 2 })));
		equal(askModel.foldSummary(1).text, expected("Other: “{answer}”", { answer: "Submit / Cancel" }));
		askSurface.dispatch(role(askSurface, "omp.ask.card"), { type: "action", act: "submit", mods: [] });
		ok(askResult.value);
		equal(askResult.value.kind, "submit");
		deepStrictEqual(askResult.value.results[0]!.selectedOptions, ["Submit"]);
		deepStrictEqual(askResult.value.results[0]!.options, ["Submit", "Other…"]);
		equal(askResult.value.results[0]!.question, "Submit");
		equal(askResult.value.results[0]!.note, "Literal user note");
		equal(askResult.value.results[0]!.noteOption, "Submit");
		equal(askResult.value.results[1]!.customInput, "Submit / Cancel");
		const duplicate = ask.displayLabels({ ...question, options: [{ label: "Submit" }, { label: "Submit" }, { label: "Other…" }], recommended: undefined });
		equal(new Set(duplicate).size, duplicate.length, "Duplicate/colliding answer labels remain distinguishable");
		const literalBadge = "Submit (Recommended)";
		ok(ask.displayLabels({ ...question, options: [{ label: literalBadge }] })[0]!.startsWith(literalBadge), "User-supplied suffix stays literal");
	} finally { askSurface.dispose(); }

	const parsed = parser.parseHtmlForm('<form><fieldset><legend>Submit</legend><label for="text">Cancel</label><input id="text" name="text" required maxlength="2"><label><input type="radio" name="decision" value="yes" required>Submit</label><label><input type="radio" name="decision" value="no">Cancel</label></fieldset></form>');
	const submittedForm: { value?: Record<string, unknown> } = {};
	const formModel = new formModels.HtmlFormModel(parsed, {
		onSubmit: data => { submittedForm.value = data; },
		onCancel() {},
	});
	const formSurface = fixture.render(() => forms.HtmlFormDialog({ model: formModel, title: "Submit" }));
	try {
		equal(nodeText(role(formSurface, "omp.ask.legend")), "Submit", "Form content is not translated");
		formModel.open(0);
		formModel.paste("1234");
		formModel.active.set("submit");
		equal(formModel.error(0), expected("At most {count} characters", { count: 2 }));
		ok(formModel.errorCount() > 0, "Current form validation remains warning-only");
		ok(formSurface.text.includes(expected("{count} flagged", { count: formModel.errorCount() })));
		equal(nodeText(action(formSurface, "submit")), expected("Submit"));
		equal(nodeText(action(formSurface, "cancel")), expected("Cancel"), "built-in cancel labels translate after moving to the form model");
		formSurface.dispatch(role(formSurface, "omp.ask.card"), { type: "action", act: "submit", mods: [] });
		ok(submittedForm.value, "Invalid answers still submit under 19.3 semantics");
		equal(submittedForm.value.text, "1234");
		equal(submittedForm.value.decision, undefined, "Unanswered canonical control stays absent");
	} finally { formSurface.dispose(); }

	let chosenApproval: unknown;
	let clock = 0;
	const approvalSurface = fixture.render(() => approvals.ApprovalDialog({
		prompt: "Submit\nCancel",
		options: { fullPrompt: "Submit\nFull caller content", grants: [{ label: "Submit", alwaysLabel: "Cancel" }], session: { label: "Remember across sessions" }, now: () => clock },
		onApprove: choice => { chosenApproval = choice; },
		onDeny() {},
	}));
	try {
		equal(nodeText(role(approvalSurface, "omp.approval.title")), "Submit");
		const choices = role(approvalSurface, "omp.approval.choices");
		const choiceLabels = () => choices.children().map(child => valueText(child.props().label));
		ok(choiceLabels().includes("Submit"), "Caller grant label stays literal");
		ok(choiceLabels().includes("Remember across sessions"), "Caller session label stays literal");
		ok(choiceLabels().includes(expected("Approve Once")));
		approvalSurface.dispatch(choices, { type: "select", item: "once" });
		equal(chosenApproval, undefined, "Approval arming delay remains active");
		clock = 10000;
		approvalSurface.dispatch(choices, { type: "select", item: "remember" });
		ok(choiceLabels().includes("Cancel"), "Caller always-grant label stays literal");
		approvalSurface.dispatch(choices, { type: "select", item: "grant0" });
		deepStrictEqual(chosenApproval, { kind: "grant", index: 0, remember: true });
		approvalSurface.dispatch(role(approvalSurface, "omp.editor.ask.approval"), { type: "action", act: "expand", mods: [] });
		ok(approvalSurface.text.includes("Full caller content"));
		equal(nodeText(action(approvalSurface, "expand")), expected("Less"));
	} finally { approvalSurface.dispose(); }

	let selected: string | undefined;
	const hookSurface = fixture.render(() => hooks.HookSelector({
		title: "Submit\nCancel",
		options: [{ label: "Submit", description: "Cancel", ...(translated ? { displayLabel: expected("Submit") } : {}) }, "Keep"],
		onSelect: label => { selected = label; }, onCancel() {},
	}));
	try {
		const picker = hookSurface.nodes("picker")[0]!;
		equal(picker.props().title, "Submit");
		equal(picker.props().subtitle, "Cancel");
		equal(picker.props().noun, expected("options"));
		equal(picker.props().empty, expected("No matching options"));
		const items = picker.props().items as readonly { id: string; label: string; detail?: string }[];
		equal(items[0]!.label, expected("Submit"));
		equal(items[0]!.detail, "Cancel");
		hookSurface.dispatch(picker, { type: "activate", item: "0" });
		equal(selected, "Submit", "Displayed selector labels never become canonical callback values");
	} finally { hookSurface.dispose(); }

	const sheetSurface = fixture.render(() => selects.SelectSheet({ title: "Submit", items: [{ id: "canonical", label: "Cancel" }], onPick: id => { selected = id; }, onCancel() {} }));
	try {
		const picker = sheetSurface.nodes("picker")[0]!;
		const actions = picker.props().actions as readonly { id: string; label: string }[];
		equal(actions.find(item => item.id === "confirm")!.label, expected("Select"));
		equal(actions.find(item => item.id === "close")!.label, expected("Close"));
		sheetSurface.dispatch(picker, { type: "action", act: "confirm", mods: [] });
		equal(selected, "canonical");
	} finally { sheetSurface.dispose(); }

	const customSheet = fixture.render(() => selects.SelectSheet({ title: "Submit", items: [{ id: "raw", label: "Cancel" }], confirmLabel: "Submit", noun: "models", onPick() {}, onCancel() {} }));
	try {
		const picker = customSheet.nodes("picker")[0]!;
		equal(picker.props().title, "Submit");
		equal(picker.props().noun, "models", "Caller-supplied nouns are not default copy");
		const actions = picker.props().actions as readonly { id: string; label: string }[];
		equal(actions.find(item => item.id === "confirm")!.label, "Submit", "Caller-supplied confirmation labels stay literal");
	} finally { customSheet.dispose(); }

	const cardSurface = fixture.render(() => selectCard.SelectCard({ title: "Submit", items: [{ value: "yes", label: "Submit" }, { value: "no", label: "Cancel" }], maxVisible: 1, onPick: value => { selected = value; }, onCancel() {} }));
	try {
		const card = cardSurface.nodes("card")[0]!;
		equal(card.props().head, "Submit");
		ok(cardSurface.text.includes(expected("Type to search")));
		cardSurface.key(card, "x", "x");
		ok(cardSurface.text.includes(expected("No matching items")));
		ok(cardSurface.text.includes(expected("Search: {query}", { query: "x" })));
		cardSurface.key(card, "backspace");
		cardSurface.dispatch(cardSurface.nodes("list")[0]!, { type: "activate", item: "no" });
		equal(selected, "no");
	} finally { cardSurface.dispose(); }

	let inputValue: string | undefined;
	const inputSurface = fixture.render(() => inputs.HookInput({ title: "Submit", placeholder: "Cancel", onSubmit: value => { inputValue = value; }, onCancel() {} }));
	try {
		const input = inputSurface.nodes("input")[0]!;
		equal(input.props().placeholder, "Cancel");
		ok(inputSurface.dispatch(input, { type: "edit", from: 0, to: 0, text: "Submit", cursor: 6, len: 0 }));
		equal(input.props().text, "Submit", "Native edit updates the original input text before submission");
		inputSurface.dispatch(role(inputSurface, "omp.overlay.hook-input"), { type: "action", act: "submit", mods: [] });
		equal(inputValue, "Submit");
		equal(nodeText(action(inputSurface, "cancel")), expected("Cancel"));
	} finally { inputSurface.dispose(); }
	const editorSurface = fixture.render(() => inputs.HookEditor({ title: "Cancel", prefill: "Submit", options: { promptStyle: true, question: "Keep" }, onSubmit: value => { inputValue = value; }, onCancel() {} }));
	try {
		equal(role(editorSurface, "omp.ask.question").props().text, "Keep");
		equal(editorSurface.nodes("editor")[0]!.props().text, "Submit");
		editorSurface.dispatch(role(editorSurface, "omp.overlay.hook-editor"), { type: "action", act: "submit", mods: [] });
		equal(inputValue, "Submit");
	} finally { editorSurface.dispose(); }

	equal(models.modelScene.title, expected("Choose your default model"));
	equal(models.modelScene.step, expected("Model"));
	equal(signIn.signInScene.title, expected("Sign in to your providers"));
	equal(signIn.signInScene.step, expected("Sign in"));
	equal(glyph.glyphScene.title, expected("Choose glyph mode"));
	equal(themes.themeScene.title, expected("Pick a theme"));
	const wizardModel: { value?: { skipSplash(): void; exit(): void; finish(): void } } = {};
	let updateMode: boolean | undefined;
	const wizardSurface = fixture.render(() => wizard.SetupWizard({
		host: { autoUpdate: true, saveAutoUpdate: (value: boolean) => { updateMode = value; }, getModels: () => ({ current: { name: "Submit" } }) },
		scenes: [updates.updatesScene], version: "19.3.0", now: () => 0, rows: () => 45, onDone() {},
		ref: model => { wizardModel.value = model; },
	}), { width: 140, height: 45, now: wizard.DISSOLVE_MS });
	try {
		equal(nodeText(role(wizardSurface, "omp.setup.hint")), expected("Press") + expected("to begin"));
		ok(wizardModel.value);
		wizardModel.value.skipSplash();
		equal(nodeText(role(wizardSurface, "omp.setup.step.label")), expected("Updates"));
		const scene = role(wizardSurface, "omp.setup.scene").props().term as { title: string };
		equal(scene.title, expected("Keep omp up to date"));
		ok(wizardSurface.text.includes(expected("Keep omp up to date")));
		const list = wizardSurface.nodes("list")[0]!;
		wizardSurface.dispatch(list, { type: "activate", item: "notify" });
		await Promise.resolve();
		await Promise.resolve();
		equal(updateMode, false, "Setup preserves the canonical notify value");
		wizardModel.value.exit();
		equal(nodeText(role(wizardSurface, "omp.setup.outro.title")), expected("You're all set"));
		equal(nodeText(role(wizardSurface, "omp.setup.outro.model")), `${expected("Default model")} · Submit`, "Configured model name stays literal");
		ok(wizardSurface.text.includes(expected("Setup saved")));
	} finally { wizardSurface.dispose(); }

	const firstTip = 'Tired of typing "keep going"? Just send a \'.\'';
	if (tips.welcomeTip) {
		equal(tips.welcomeTip({ nagRoll: 1, tipRoll: 0, preset: "ascii", tern: false }), expected(firstTip), "Shipped welcome tips translate before selection");
		equal(tips.welcomeTip({ nagRoll: 0, tipRoll: 0, preset: "unicode", tern: false }), expected("Please use nerdfont 😭."));
		equal(tips.isNewTip?.("Submit [NEW]"), true, "new-tip markers stay canonical");
	} else {
		ok(tips.tipPool && tips.pickTip, "the earlier welcome API exposes its pool and selector");
		ok(tips.tipPool(false).includes(expected(firstTip)), "Shipped welcome tips translate before rendering");
		equal(tips.pickTip(["Submit", "Cancel"], 0.75), "Cancel", "Supplied tips and weighted sampling stay canonical");
	}
	const arbitraryTip = "Submit [Cancel](https://example.test/canonical)";
	const styledTip = tips.tipText(arbitraryTip, { preset: "ascii", platform: "linux" }) as readonly { t: string; href?: string }[];
	deepStrictEqual(styledTip, [{ t: "Submit " }, { t: "Cancel", s: "link", href: "https://example.test/canonical" }]);
	const welcomeSurface = fixture.render(() => welcome.Welcome({ version: () => "19.3.0", update: () => ({ phase: "ready", version: "19.3.1" }), tip: () => expected(firstTip), keys: () => ({ preset: "ascii", platform: "linux" }), introStart: () => null }));
	try {
		ok(welcomeSurface.text.includes(expected(firstTip)));
		ok(welcomeSurface.text.includes(expected("next launch")));
		equal(nodeText(role(welcomeSurface, "omp.welcome.wordmark")), "omp");
		equal(nodeText(role(welcomeSurface, "omp.welcome.version")), `v19.3.0 → v19.3.1${expected(" next launch")}`);
	} finally { welcomeSurface.dispose(); }

	return ["ask", "html-form", "approval", "hook-selector", "select-sheet", "select-card", "hook-input", "hook-editor", "setup", "welcome"];
}
