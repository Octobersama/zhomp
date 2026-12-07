import assert from "node:assert/strict";
import type { CurrentUiFixture, CurrentUiNode, CurrentUiRender } from "./current-ui-fixtures";
import { assertCurrentGitSurface } from "./current-git-surface";

type Component = (props: Record<string, unknown>) => unknown;
type Constructor<T> = new (...args: unknown[]) => T;

async function exported<T>(fixture: CurrentUiFixture, path: string, name: string): Promise<T> {
	const module = await fixture.loadModule(path);
	assert(module !== null && typeof module === "object", `${path} must load`);
	const value = (module as Record<string, unknown>)[name];
	assert.equal(typeof value, "function", `${path} must export ${name}`);
	return value as T;
}

function role(view: CurrentUiRender, name: string): CurrentUiNode {
	const node = view.nodes().find(node => node.props().role === name);
	assert(node, `Missing current native node ${name}`);
	return node;
}

function action(view: CurrentUiRender, id: string): CurrentUiNode {
	const nodes = view.nodes().filter(node => {
		const actions = node.props().actions;
		return actions !== null && typeof actions === "object" && !Array.isArray(actions) &&
			(actions as Record<string, unknown>).click === id;
	});
	assert.equal(nodes.length, 1, `Expected one native action ${id}`);
	return nodes[0]!;
}

function nativeText(view: CurrentUiRender): string {
	return JSON.stringify(view.snapshot);
}

function contains(text: string, expected: string, family: string): void {
	assert(text.includes(expected), `${family} must show ${JSON.stringify(expected)}`);
}

interface UsageModel {
	readonly loaded: Promise<void>;
	readonly data: { reports: readonly unknown[] };
	view: string;
	setView(view: string): void;
	close(): void;
}

interface ContextModel {
	state: string;
	readonly data: { categories: readonly { id: string; label: string; entries: readonly { text: string }[] }[] };
}

interface WizardModel {
	readonly state: { name: string; transport: string | null; authMethod: string };
	readonly step: string;
}

interface ProcessModel {
	readonly board: { set(value: unknown): void };
	dispose(): void;
}

/** Actual current components and their own state; all effects stay in capture-only fixture callbacks. */
export async function assertCurrentManagementSurface(
	fixture: CurrentUiFixture,
	translated: boolean,
	dictionary: Readonly<Record<string, string>>,
): Promise<string[]> {
	const shown = (key: string): string => translated ? dictionary[key] ?? key : key;
	const families: string[] = [];
	const now = Date.UTC(2026, 0, 2, 12);

	const UsageDashboard = await exported<Component>(fixture, "src/ui/overlays/panels/usage-dashboard.tsx", "UsageDashboard");
	const UsageDashboardModel = await exported<Constructor<UsageModel>>(fixture,
		"src/ui/overlays/panels/usage-dashboard-model.ts", "UsageDashboardModel");
	let usageClosed = 0;
	const reports: unknown[] = [];
	const usage = new UsageDashboardModel({
		reports,
		sessionAiu: { nano: 1_250_000_000, unknownCalls: 2 },
		renderDetail: () => "Raw quota output: Model / high / user@example.test",
		loadActivity: async (push: (points: readonly unknown[]) => void) => { push([]); },
		onClose: () => { usageClosed++; },
		terminalRows: () => 48,
		now: () => now,
	});
	await usage.loaded;
	const usageView = fixture.render(() => UsageDashboard({ model: usage }));
	try {
		contains(usageView.text, shown("Usage"), "usage terminal");
		contains(usageView.text, shown("Session AI Credits"), "usage credits terminal");
		contains(nativeText(usageView), shown("Session AI Credits"), "usage credits native");
		contains(nativeText(usageView), "1.2500+", "server-reported credit value");
		assert.equal(usage.data.reports, reports, "usage report identity remains original");
		usage.setView("detail");
		assert.equal(usage.view, "detail", "view enum remains canonical");
		contains(usageView.text, "Raw quota output: Model / high / user@example.test", "raw quota report");
		assert(usageView.key(role(usageView, "omp.usage.dashboard"), "escape"));
		assert.equal(usage.view, "overview", "cancel from detail returns to canonical overview");
		assert(usageView.key(role(usageView, "omp.usage.dashboard"), "escape"));
		assert.equal(usageClosed, 1);
	} finally {
		usageView.dispose();
		usage.close();
	}
	families.push("usage");

	const JobsPanel = await exported<Component>(fixture, "src/ui/overlays/pickers/jobs-panel.tsx", "JobsPanel");
	const job = { id: "job-English-id", type: "bash", status: "running", label: "Output / Running / 用户任务", startTime: now - 1_000 };
	const inspected: string[] = [];
	const cancelled: string[] = [];
	let jobsClosed = 0;
	const jobs = fixture.render(() => JobsPanel({
		source: {
			load: () => ({ running: [job], recent: [] }),
			inspect: (id: string) => {
				inspected.push(id);
				return { pids: [4242], cwd: "C:/Work/Output", output: "Running\nOutput\nModel high\n用户输出", artifactId: "raw-English-id" };
			},
			cancel: (id: string) => { cancelled.push(id); },
			close: () => { jobsClosed++; },
		},
		now: () => now,
	}));
	try {
		contains(jobs.text, shown("Background jobs"), "jobs terminal");
		contains(nativeText(jobs), shown("Output"), "jobs output label");
		contains(nativeText(jobs), shown("Running"), "jobs status label");
		contains(nativeText(jobs), job.label, "user job label");
		contains(jobs.text, "Model high", "raw job output");
		contains(nativeText(jobs), "local://raw-English-id.log", "job artifact URI");
		assert(inspected.length > 0 && inspected.every(id => id === job.id), "inspection receives canonical job IDs");
		jobs.dispatch(action(jobs, "cancel"), { type: "action", act: "cancel" });
		assert.deepEqual(cancelled, [job.id], "cancel callback receives original job ID only");
		assert.equal(job.status, "running", "fixture job status is never translated");
		jobs.dispatch(action(jobs, "close"), { type: "action", act: "close" });
		assert.equal(jobsClosed, 1);
	} finally {
		jobs.dispose();
	}
	families.push("jobs");

	const contextModule = "src/ui/overlays/panels/context-viewer.tsx";
	const ContextViewer = await exported<Component>(fixture, contextModule, "ContextViewer");
	const ContextViewerModel = await exported<Constructor<ContextModel>>(fixture, contextModule, "ContextViewerModel");
	let contextClosed = 0;
	const contextData = {
		breakdown: { model: { id: "high", name: "Model English" }, contextWindow: 1_000, usedTokens: 100, freeTokens: 700, autoCompactBufferTokens: 200 },
		categories: [{ id: "system-prompt", label: "System Prompt", tokens: 100, entries: [
			{ id: "user-id", label: "Model user label", text: "System Prompt / user-authored content", tokens: 60 },
			{ id: "second-id", label: "Second user label", text: "Raw second entry", tokens: 40 },
		] }],
	};
	const context = new ContextViewerModel(contextData, () => 50, () => { contextClosed++; });
	const contextView = fixture.render(() => ContextViewer({ model: context }));
	try {
		contains(contextView.text, shown("Context"), "context terminal");
		contains(nativeText(contextView), shown("System Prompt"), "context category label");
		contains(contextView.text, "Model English", "model identity");
		assert.equal(context.data, contextData, "context source snapshot identity remains original");
		assert.equal(context.data.categories[0]?.id, "system-prompt");
		assert.equal(context.data.categories[0]?.label, "System Prompt");
		assert(contextView.key(role(contextView, "omp.context"), "enter"));
		assert.equal(context.state, "category");
		contains(nativeText(contextView), "System Prompt / user-authored content", "context entry content");
		contextView.dispatch(action(contextView, "back"), { type: "action", act: "back" });
		assert.equal(context.state, "overview");
		contextView.dispatch(action(contextView, "close"), { type: "action", act: "close" });
		assert.equal(contextClosed, 1);
	} finally {
		contextView.dispose();
	}
	families.push("context");

	const SessionInfo = await exported<Component>(fixture, "src/ui/overlays/panels/session-info.tsx", "SessionInfo");
	const parseSessionReport = await exported<(report: string, theme: unknown) => readonly { head?: string; entries: readonly Record<string, unknown>[] }[]>(fixture,
		"src/ui/overlays/panels/session-info.tsx", "parseSessionReport");
	const sessionModule = await fixture.loadModule("src/ui/overlays/panels/session-info.tsx") as {
		SESSION_INFO_SHEET: { readonly role: string; readonly head: string };
	};
	const field = (key: string, value: string): string => `\u001b[2m${key}:\u001b[39m ${value}`;
	const report = [field("ID", "Session info"), field("File", "C:/Work/Model.jsonl"), "Provider", field("Model", "Model/high"), "Tokens", field("Total", "42"), "MCP Servers", field("Model", "connected")].join("\n");
	const parsed = parseSessionReport(report, fixture.theme);
	assert(parsed.some(section => section.head === "Provider"), "raw report grouping remains English");
	assert(parsed.some(section => section.head === "Tokens" && section.entries.some(entry => entry.key === "Total")), "raw total key remains canonical");
	const copied: string[] = [];
	const info = fixture.render(() => SessionInfo({ report, theme: fixture.theme, rows: () => 48, onClose() {}, onCopy: (value: string) => copied.push(value) }));
	try {
		contains(info.text, shown("Session Info"), "session terminal");
		assert.equal(sessionModule.SESSION_INFO_SHEET.role, "omp.overlay.sessionInfo");
		assert.equal(sessionModule.SESSION_INFO_SHEET.head, shown("Session info"), "native sheet owns the session heading");
		contains(nativeText(info), "Model/high", "session model identity");
		contains(info.text, "C:/Work/Model.jsonl", "session file path");
		const copy = info.nodes().find(node => node.props().role === "omp.info.copy");
		assert(copy, "session ID has a native copy target");
		info.dispatch(copy, { type: "action", act: "copy" });
		assert.deepEqual(copied, ["Session info"], "copy uses raw report value, not translated display text");
	} finally {
		info.dispose();
	}
	families.push("session-info");

	const StatsNotice = await exported<Component>(fixture, "src/ui/overlays/panels/stats-notice.tsx", "StatsNotice");
	const url = "http://127.0.0.1:8844/Model?name=English";
	let opened = 0;
	const stats = fixture.render(() => StatsNotice({ message: "Raw dashboard notice", url, onOpen: () => { opened++; } }));
	try {
		contains(nativeText(stats), shown("Open dashboard ↗"), "stats action label");
		assert(stats.nodes().some(node => node.props().href === url), "stats href remains byte-for-byte original");
		stats.dispatch(action(stats, "open"), { type: "action", act: "open" });
		assert.equal(opened, 1);
	} finally { stats.dispose(); }
	const ReportPanel = await exported<Component>(fixture, "src/ui/overlays/panels/report-panel.tsx", "ReportPanel");
	let reportClosed = 0;
	const reportView = fixture.render(() => ReportPanel({
		title: "User report title", body: StatsNotice({ message: "Raw output: Close / Output / high", url, onOpen() {} }),
		closeKey: "Esc", onClose: () => { reportClosed++; },
	}));
	try {
		contains(reportView.text, "User report title", "user report title");
		contains(reportView.text, "Raw output: Close / Output / high", "raw report body");
		contains(nativeText(reportView), shown("Close"), "report close label");
		reportView.dispatch(action(reportView, "close"), { type: "action", act: "close" });
		assert.equal(reportClosed, 1);
	} finally { reportView.dispose(); }
	const PauseScreen = await exported<Component>(fixture, "src/ui/overlays/panels/pause-screen.tsx", "PauseScreen");
	let resumed = 0;
	const pause = fixture.render(() => PauseScreen({ sessionName: "Paused / user session", since: () => now, work: () => ({ unsettledTurns: 2, unfinishedJobs: 3 }), onResume: () => { resumed++; } }));
	try {
		contains(pause.text, shown("Pausing — waiting for work to settle"), "pause status terminal");
		contains(nativeText(pause), "Paused / user session", "user session name");
		contains(nativeText(pause), shown("Resume"), "resume action");
		pause.dispatch(action(pause, "resume"), { type: "action", act: "resume" });
		assert.equal(resumed, 1);
	} finally { pause.dispose(); }
	families.push("management-chrome");

	const MCPAddWizardModel = await exported<Constructor<WizardModel>>(fixture,
		"src/ui/overlays/panels/mcp-add-wizard-model.ts", "MCPAddWizardModel");
	const MCPAddWizard = await exported<Component>(fixture, "src/ui/overlays/panels/mcp-add-wizard.tsx", "MCPAddWizard");
	let wizardCancelled = 0;
	const forbidden = (): never => { throw new Error("Offline MCP fixture must not authenticate or connect"); };
	const wizard = new MCPAddWizardModel({ validateServerName: () => undefined, analyzeAuthError: forbidden, discoverOAuthEndpoints: forbidden, fetchResourceMetadataScopes: forbidden },
		{ onComplete: forbidden, onCancel: () => { wizardCancelled++; }, onOAuth: forbidden, onTestConnection: forbidden },
		{ theme: () => fixture.theme }, { initialName: "Server-English-id", configPathLabel: () => "C:/Work/.mcp.json" });
	const wizardView = fixture.render(() => MCPAddWizard({ model: wizard }));
	try {
		contains(nativeText(wizardView), shown("How does omp reach it?"), "MCP current step title");
		contains(wizardView.text, shown("Local command"), "MCP transport terminal");
		assert.equal(wizard.state.name, "Server-English-id");
		assert.equal(wizard.step, "transport");
		assert.equal(wizard.state.transport, null);
		assert.equal(wizard.state.authMethod, "none");
		const wizardModule = await fixture.loadModule("src/ui/overlays/panels/mcp-add-wizard-model.ts") as { PHASES: readonly string[] };
		assert.deepEqual(wizardModule.PHASES, ["Name", "Transport", "Connection", "Auth", "Scope", "Review"], "phase keys remain canonical while their labels translate");
		wizardView.dispatch(action(wizardView, "cancel"), { type: "action", act: "cancel" });
		assert.equal(wizardCancelled, 1);
	} finally { wizardView.dispose(); }
	families.push("mcp-management");

	const AdvisorConfigOverlay = await exported<Component>(fixture, "src/ui/overlays/advisor-config/advisor-config.tsx", "AdvisorConfigOverlay");
	const advisorDoc = { advisors: [{ name: "DEFAULT-English-advisor", model: "provider/Model:high", instructions: "Shared instructions / user-authored text" }], instructions: "Shared instructions / user-authored global text", warnings: [] };
	let advisorClosed = 0;
	const advisor = fixture.render(() => AdvisorConfigOverlay({
		deps: { getAvailableModels: () => [], resolveModel: () => undefined, mruOrder: [], defaultToolNames: new Set(["read", "grep", "glob"]), scopedModels: [], availableToolNames: ["read", "grep", "glob"], defaultModelLabel: "DEFAULT" },
		scope: "project", doc: advisorDoc,
		callbacks: { loadDoc: async () => advisorDoc, save: async () => { throw new Error("Fixture must not save advisor config"); }, close: () => { advisorClosed++; }, notify() {} },
		now: () => now,
	}));
	try {
		contains(advisor.text, shown("Advisor configuration · {scope}{unsaved}").replace("{scope}", "project").replace("{unsaved}", ""), "advisor terminal title");
		contains(nativeText(advisor), shown("Shared instructions"), "advisor native section");
		contains(nativeText(advisor), "DEFAULT-English-advisor", "advisor name");
		contains(nativeText(advisor), "provider/Model:high", "advisor model selector");
		assert.equal(advisorDoc.advisors[0]?.instructions, "Shared instructions / user-authored text");
		const [root] = advisor.nodes("prefs");
		assert(root);
		advisor.dispatch(root, { type: "action", act: "close" });
		assert.equal(advisorClosed, 1);
	} finally { advisor.dispose(); }
	families.push("advisor-config");

	const AgentHub = await exported<Component>(fixture, "src/ui/overlays/pickers/agent-hub.tsx", "AgentHub");
	let hubClosed = 0;
	const hub = fixture.render(() => AgentHub({
		registry: { list: () => [], get: () => undefined, onChange: () => () => {} },
		observers: { getSessions: () => [], getSession: () => undefined, onChange: () => () => {} },
		activity: { setLive() {}, sync: async () => {}, query: () => [], recent: () => [] },
		irc: { unreadCount: () => 0 }, lifecycle: forbidden, loadPersisted: async () => {}, hubKeys: [], rows: () => 48,
		onDone: () => { hubClosed++; }, now: () => now,
	}));
	try {
		contains(hub.text, shown("Agent Hub"), "agent hub terminal");
		contains(nativeText(hub), shown("Agents"), "agent hub native title");
		const [picker] = hub.nodes("picker");
		assert(picker, "AgentHub exposes its picker event root");
		assert(hub.key(picker, "escape"));
		assert.equal(hubClosed, 1);
	} finally { hub.dispose(); }
	families.push("agent-views");

	const PsTopModel = await exported<Constructor<ProcessModel>>(fixture, "src/ui/apps/ps-top/model.ts", "PsTopModel");
	const PsTop = await exported<Component>(fixture, "src/ui/apps/ps-top/ps-top.tsx", "PsTop");
	let processClosed = 0;
	const processModel = new PsTopModel({ collectBoard: forbidden, watch: forbidden, act: forbidden, describe: forbidden, logs: forbidden, close() {} },
		{ all: false, rows: () => 48, onQuit: () => { processClosed++; } });
	processModel.board.set({ reports: [] });
	const processes = fixture.render(() => PsTop({ model: processModel }));
	try {
		contains(processes.text, shown(" No units."), "process empty terminal");
		contains(nativeText(processes), shown("Processes"), "process native title");
		assert(processes.key(role(processes, "omp.app.ps"), "q"));
		assert.equal(processClosed, 1);
	} finally { processes.dispose(); processModel.dispose(); }
	families.push("process");

	if (fixture.hasModule("src/session/scheduled-prompts.ts")) {
		const commands = await fixture.loadModule("src/slash-commands/builtin-session.ts") as {
			BUILTIN_SESSION_SLASH_COMMANDS: readonly {
				name: string;
				handleTui?(command: { args: string }, runtime: Record<string, unknown>): Promise<void>;
			}[];
		};
		const secrets = commands.BUILTIN_SESSION_SLASH_COMMANDS.find(command => command.name === "secrets");
		assert(secrets?.handleTui, "the real secrets command exposes its TUI handler");
		const secretReports: { title: string; body(): unknown }[] = [];
		const hiddenInputs: { title: string; options: { secret: boolean } }[] = [];
		const confirmations: { title: string; message: string }[] = [];
		const settings = await fixture.loadModule("src/config/settings.ts") as { Settings: { readonly instance: unknown } };
		const runtime = {
			draftDetached: true,
			ctx: {
				settings: settings.Settings.instance,
				session: {
					userSecretStore: Promise.resolve({
						encrypted: false, listMeta: () => [{ id: "fixture-secret" }],
						has: () => true, get: () => "fixture-old-value", set: forbidden, delete: forbidden,
					}),
					obfuscator: { getNamedSecrets: () => [] }, registerNamedSecret: forbidden,
				},
				showCommandReport(report: { title: string; body(): unknown }) { secretReports.push(report); },
				async showHookInput(title: string, _placeholder: string | undefined, options: { secret: boolean }) {
					hiddenInputs.push({ title, options });
					return title === shown("Secret value") ? "fixture-hidden-value" : undefined;
				},
				async showHookConfirm(title: string, message: string) { confirmations.push({ title, message }); return false; },
				showWarning: forbidden, invalidateSecretsAutocomplete: forbidden,
			},
		};
		await secrets.handleTui({ args: "list" }, runtime);
		assert.equal(secretReports[0]?.title, shown("Secrets"));
		const secretReport = fixture.render(() => secretReports[0]!.body());
		try {
			contains(secretReport.text, shown("Saved secrets:"), "saved secret list heading");
			contains(secretReport.text, "@s:fixture-secret", "canonical secret ID");
			contains(secretReport.text, shown("Session-only secrets:"), "ephemeral secret list heading");
		} finally { secretReport.dispose(); }
		await secrets.handleTui({ args: "add" }, runtime);
		await secrets.handleTui({ args: "add fixture-secret" }, runtime);
		assert.deepEqual(hiddenInputs.map(input => input.title), [shown("Name for the secret"), shown("Secret value")]);
		assert(hiddenInputs.every(input => input.options.secret === true), "both secret inputs retain hidden-entry semantics");
		assert.equal(confirmations[0]?.title, shown("Overwrite secret?"));
		assert.equal(confirmations[0]?.message, shown("Replace the saved value for @s:{id}?").replace("{id}", "fixture-secret"));
		const schedule = await fixture.loadModule("src/session/scheduled-prompts.ts") as {
			formatScheduledList(prompts: readonly unknown[], now: number): string;
			formatScheduledConfirmation(prompt: unknown, now: number): string;
		};
		const scheduled = { id: 14, text: "Submit / user-authored scheduled prompt", dueAt: now + 60_000, createdAt: now };
		const listing = schedule.formatScheduledList([scheduled], now);
		contains(listing, "#14", "scheduled prompt canonical ID");
		contains(listing, scheduled.text, "scheduled prompt user content");
		contains(listing, shown("Cancel one with /schedule cancel <id>, or all with /schedule cancel all."), "scheduled prompt help");
		assert.equal(schedule.formatScheduledList([], now), shown("No scheduled prompts. Schedule one with /schedule <2h30m|14:05|reset> <prompt>."));
		contains(schedule.formatScheduledConfirmation(scheduled, now), "#14", "scheduled confirmation canonical ID");
		families.push("secret-schedule-shells");
	}

	return [...families, ...await assertCurrentGitSurface(fixture, translated, dictionary)];
}
