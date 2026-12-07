import { readFileSync } from "node:fs";
import { dirname, extname, isAbsolute, resolve } from "node:path";
import type { Dictionary } from "../extensions/zhomp";
import { reportDiagnostic } from "./diagnostics";
import { MODEL_HUB_TEXT_KEYS } from "./model-text";


const LEGACY_MARKERS = [
	"#footerHint(): string {",
	"#emptyStateMessage(): string | undefined {",
	"readonly #frame: HubFrame = new HubFrame(\n\t\t\"Models\",",
	"#statusRow(width: number): string {",
	"const RECENT_LIMIT = 15;",
];
const LEGACY_1832_OAUTH_MARKER = 'theme.fg("accent", `  ${theme.nav.cursor} Log in with OAuth (Enter)`)';
const PROVIDER_ANSI_OAUTH_MARKER = 'theme.fg("accent", `  ${theme.nav.cursor} Log in with OAuth (${formatKeyHint("enter")})`)';

const DESCRIBED_MARKERS = [
	"#footerHint(): string {",
	"#footerHints(): (NativeHint | undefined)[] {",
	"nativeSheet(cx: DescribeContext): boolean {",
	"describeHubFrame(\n\t\t\t\"omp.overlay.model-hub\",\n\t\t\t\"Models\",",
	"#describePicker(): NativeNode {",
	"#emptyStateMessage(): string | undefined {",
	"const RECENT_LIMIT = 15;",
];

const DESCRIBED_PRESET_MARKERS = [
	`const presets =\n\t\t\t\t\tthis.#presets().names.length > 0 ? \` · \${formatKeyHints(["ctrl+left", "ctrl+right"])} preset\` : "";`,
	`const switchPreset = this.#presets().names.length > 0 ? \` · \${formatKeyHints(["p", "shift+p"])} preset\` : "";`,
];

const DESCRIBED_COMPACTION_MARKERS = [
	"const COMPACTION_INPUT_HINT = \"400k base · f400k fixed · 80% · empty resets\";",
	"#openCompactionStrip(): void {",
	"keys(\"compaction limit\", \"k\")",
];

const JSX_MARKERS = [
	'export function ModelHub(props: ModelHubProps): JSXNode {',
	'function hubProps(hub: ModelHubState): TspPickerProps {',
	'const term: ModelHubTerm = { role: "omp.model-hub", hub };',
] as const;
const JSX_STATE_MARKERS = [
	'export class ModelHubState {',
	'export const COMPACTION_INPUT_HINT = "400k base · f400k fixed · 80% · empty resets";',
	'const RECENT_LIMIT = 15;',
] as const;
const JSX_STYLE_MARKERS = [
	'export function footerHint(theme: Theme, hub: ModelHubState): string {',
	'function paintHub(node: UiNode, cx: PaintContext) {',
	'defineRolePainter("picker", "omp.model-hub", paintHub);',
] as const;
type ModelHubShape = "legacy" | "described" | "described-presets" | "described-compaction-presets" | "jsx" | "jsx-state" | "jsx-style";

interface ExactPatch {
	before: string;
	after: string;
	count: number;
}

function countOccurrences(source: string, search: string): number {
	let count = 0;
	let offset = 0;
	while ((offset = source.indexOf(search, offset)) !== -1) {
		count++;
		offset += search.length;
	}
	return count;
}

function applyPatches(source: string, patches: readonly ExactPatch[]): string | undefined {
	const replacements: Array<{ start: number; end: number; value: string }> = [];
	for (const patch of patches) {
		let count = 0;
		let index = 0;
		while ((index = source.indexOf(patch.before, index)) !== -1) {
			replacements.push({ start: index, end: index + patch.before.length, value: patch.after });
			count++;
			index += patch.before.length;
		}
		if (count !== patch.count) return undefined;
	}
	replacements.sort((left, right) => left.start - right.start);
	const output: string[] = [];
	let offset = 0;
	for (const replacement of replacements) {
		if (replacement.start < offset) return undefined;
		output.push(source.slice(offset, replacement.start), replacement.value);
		offset = replacement.end;
	}
	output.push(source.slice(offset));
	return output.join("");
}

function isSupportedShape(source: string): ModelHubShape | undefined {
	if (source.includes("__zhompModelHub")) return undefined;
	if (JSX_MARKERS.every(marker => countOccurrences(source, marker) === 1)) return "jsx";
	if (JSX_STATE_MARKERS.every(marker => countOccurrences(source, marker) === 1)) return "jsx-state";
	if (JSX_STYLE_MARKERS.every(marker => countOccurrences(source, marker) === 1)) return "jsx-style";
	const described = countOccurrences(source, "#footerHints(): (NativeHint | undefined)[] {") === 1;
	if (described) {
		if (countOccurrences(source, LEGACY_1832_OAUTH_MARKER) !== 0 || countOccurrences(source, PROVIDER_ANSI_OAUTH_MARKER) !== 1) return undefined;
		if (!DESCRIBED_MARKERS.every(marker => countOccurrences(source, marker) === 1)) return undefined;
		const presetMarkerCounts = DESCRIBED_PRESET_MARKERS.map(marker => countOccurrences(source, marker));
		const hasPresets = presetMarkerCounts.every(count => count === 1);
		if (!hasPresets && !presetMarkerCounts.every(count => count === 0)) return undefined;
		const compactionMarkerCounts = DESCRIBED_COMPACTION_MARKERS.map(marker => countOccurrences(source, marker));
		const hasCompaction = compactionMarkerCounts.every(count => count === 1);
		if (!hasCompaction && !compactionMarkerCounts.every(count => count === 0)) return undefined;
		if (hasCompaction) return hasPresets ? "described-compaction-presets" : undefined;
		return hasPresets ? "described-presets" : "described";
	}
	if (source.includes("#footerHints()") || source.includes("describeHubFrame(") || source.includes("DescribeContext")) return undefined;
	if (!LEGACY_MARKERS.every(marker => countOccurrences(source, marker) === 1)) return undefined;
	const legacyOauthCount = countOccurrences(source, LEGACY_1832_OAUTH_MARKER);
	const providerOauthCount = countOccurrences(source, PROVIDER_ANSI_OAUTH_MARKER);
	if (legacyOauthCount === 1 && providerOauthCount === 0) return "legacy";
	return legacyOauthCount === 0 && providerOauthCount === 1 ? "legacy" : undefined;
}

function getTextTranslations(dictionary: Dictionary): Record<string, string> {
	const translations: Record<string, string> = Object.create(null) as Record<string, string>;
	for (const key of MODEL_HUB_TEXT_KEYS) {
		if (!Object.prototype.hasOwnProperty.call(dictionary, key)) continue;
		const value: unknown = dictionary[key];
		if (typeof value === "string" && value.length > 0 && value !== key) translations[key] = value;
	}
	return translations;
}

function modelHubHelpers(translations: Record<string, string>): string {
	return `const __zhompModelHubTranslations: Readonly<Record<string, string>> = Object.freeze(${JSON.stringify(translations)});\n` +
		`function __zhompModelHubText(source: string, values?: Readonly<Record<string, string>>): string {\n` +
		`\tlet text = Object.prototype.hasOwnProperty.call(__zhompModelHubTranslations, source)\n` +
		`\t\t? __zhompModelHubTranslations[source] ?? source\n` +
		`\t\t: source;\n` +
		`\tif (values) {\n` +
		`\t\tfor (const [key, value] of Object.entries(values)) {\n` +
		`\t\t\ttext = text.replaceAll(\`{\${key}}\`, () => value);\n` +
		`\t\t}\n` +
		`\t}\n` +
		`\treturn text;\n` +
		`}`;
}

function commonPatches(shape: ModelHubShape): ExactPatch[] {
	const described = shape !== "legacy";
	return [
		{
			before: `readonly #frame: HubFrame = new HubFrame(\n\t\t\"Models\",`,
			after: `readonly #frame: HubFrame = new HubFrame(\n\t\t__zhompModelHubText(\"Models\"),`,
			count: 1,
		},
		{
			before: `label: \"Roles\",`,
			after: `label: __zhompModelHubText(\"Roles\"),`,
			count: described ? 2 : 1,
		},
		{
			before: `label: \"All models\",`,
			after: `label: __zhompModelHubText(\"All models\"),`,
			count: described ? 2 : 1,
		},
		{
			before: `theme.fg("dim", "Roles:")`,
			after: `theme.fg("dim", __zhompModelHubText("Roles:"))`,
			count: 1,
		},
		{
			before: `if (entry.kind === \"recent\") return \"  No recently used models yet\";`,
			after: `if (entry.kind === \"recent\") return \`  \${__zhompModelHubText(\"No recently used models yet\")}\`;`,
			count: 1,
		},
		{
			before: `return \`  No matching models in \${entry.label}. Switch to All models to search every provider.\`;`,
			after: `return \`  \${__zhompModelHubText(\"No matching models in {provider}. Switch to All models to search every provider.\", { provider: entry.label })}\`;`,
			count: 1,
		},
		{
			before: `text = \`Recently used models\${scopedSuffix}\`;`,
			after: `text = \`\${__zhompModelHubText(\"Recently used models\")}\${scopedSuffix}\`;`,
			count: 1,
		},
		{
			before: `text = \`All available models\${scopedSuffix}\`;`,
			after: `text = \`\${__zhompModelHubText(\"All available models\")}\${scopedSuffix}\`;`,
			count: 1,
		},
		{
			before: `text = \"Model roles — f adds a retry fallback, cleared roles fall back to auto-selection\";`,
			after: `text = __zhompModelHubText(\"Model roles — {key} adds a retry fallback, cleared roles fall back to auto-selection\", { key: \"f\" });`,
			count: described ? 0 : 1,
		},
		{
			before: `text = \`Model roles — \${formatKeyHint(\"f\")} adds a retry fallback, cleared roles fall back to auto-selection\`;`,
			after: `text = __zhompModelHubText(\"Model roles — {key} adds a retry fallback, cleared roles fall back to auto-selection\", { key: formatKeyHint(\"f\") });`,
			count: described ? 1 : 0,
		},
		{
			before: `const label = rowDef.kind === \"newRole\" ? \"+ New role…\" : \"+ New fallback…\";`,
			after: `const label = rowDef.kind === \"newRole\" ? \`+ \${__zhompModelHubText(\"New role…\")}\` : \`+ \${__zhompModelHubText(\"New fallback…\")}\`;`,
			count: 1,
		},
		{
			before: `this.#browser = new ModelBrowser(settings, {\n\t\t\temptyText: () => this.#emptyStateMessage(),\n\t\t});`,
			after: `this.#browser = new ModelBrowser(settings, {\n\t\t\temptyText: () => this.#emptyStateMessage() ??\n\t\t\t(this.#browser.query.trim() ? __zhompModelHubText("No matching models") : __zhompModelHubText("No models available in this scope")),\n\t\t});`,
			count: 1,
		},
		{
			before: `theme.fg("dim", "Kind:")`,
			after: `theme.fg("dim", __zhompModelHubText("Kind:"))`,
			count: 1,
		},
		{
			before: `MODEL_KIND_TABS.map(kind => ({ label: kind }))`,
			after: `MODEL_KIND_TABS.map(kind => ({ label: kind === "all" ? __zhompModelHubText("All") : kind }))`,
			count: 1,
		},
		{
			before: `ROLE_TABS.map(tab => ({ label: tab === "kind" ? "kinds" : tab }))`,
			after: `ROLE_TABS.map(tab => ({ label: tab === "all" ? __zhompModelHubText("All") : tab === "chat" ? __zhompModelHubText("Chat") : __zhompModelHubText("Kinds") }))`,
			count: 1,
		},
		{
			before: 'if (hiddenAbove > 0) parts.push(`↑ ${hiddenAbove} more`);',
			after: 'if (hiddenAbove > 0) parts.push(`↑ ${__zhompModelHubText("{count} more", { count: String(hiddenAbove) })}`);',
			count: 1,
		},
		{
			before: 'if (hiddenBelow > 0) parts.push(`↓ ${hiddenBelow} more`);',
			after: 'if (hiddenBelow > 0) parts.push(`↓ ${__zhompModelHubText("{count} more", { count: String(hiddenBelow) })}`);',
			count: 1,
		},
	];
}

const PROVIDER_DISCOVERY_PATCHES: readonly ExactPatch[] = [
	{
		before: '? `  Using cached model list from ${age}. Live refresh is still pending.`',
		after: '? `  ${__zhompModelHubText("Using cached model list from {age}. Live refresh is still pending.", { age })}`',
		count: 1,
	},
	{
		before: ': "  Using cached model list. Live refresh is still pending.";',
		after: ': `  ${__zhompModelHubText("Using cached model list. Live refresh is still pending.")}`;',
		count: 1,
	},
	{
		before: 'return age ? `  Provider unavailable. Using cached model list from ${age}.` : "  Provider unavailable.";',
		after: 'return age ? `  ${__zhompModelHubText("Provider unavailable. Using cached model list from {age}.", { age })}` : `  ${__zhompModelHubText("Provider unavailable.")}`;',
		count: 1,
	},
	{
		before: 'return "  Provider requires authentication before models can be discovered.";',
		after: 'return `  ${__zhompModelHubText("Provider requires authentication before models can be discovered.")}`;',
		count: 1,
	},
	{
		before: 'return "  Provider has not been refreshed yet.";',
		after: 'return `  ${__zhompModelHubText("Provider has not been refreshed yet.")}`;',
		count: 1,
	},
	{
		before: 'return "  Discovery succeeded but returned 0 models. Check that /models returns { data: [{ id }] }.";',
		after: 'return `  ${__zhompModelHubText("Discovery succeeded but returned 0 models. Check that /models returns { data: [{ id }] }.")}`;',
		count: 1,
	},
	{
		before: 'if (ageMs < 60_000) return "less than a minute ago";',
		after: 'if (ageMs < 60_000) return __zhompModelHubText("less than a minute ago");',
		count: 1,
	},
	{
		before: 'return `${Math.round(ageMs / 60_000)}m ago`;',
		after: 'return __zhompModelHubText("{count}m ago", { count: String(Math.round(ageMs / 60_000)) });',
		count: 1,
	},
];

const PROVIDER_ANSI_STATUS_PATCHES: readonly ExactPatch[] = [
	{
		before: 'text = `${entry.label} · not configured`;',
		after: 'text = `${entry.label} · ${__zhompModelHubText("not configured")}`;',
		count: 1,
	},
	{
		before: 'text = `${entry.label} · refreshing model list…`;',
		after: 'text = `${entry.label} · ${__zhompModelHubText("refreshing model list…")}`;',
		count: 1,
	},
	{
		before: 'text = `${entry.label} · ${entry.annotation ?? "0"} models${scopedSuffix}`;',
		after: 'text = `${entry.label} · ${__zhompModelHubText("{count} models", { count: entry.annotation ?? "0" })}${scopedSuffix}`;',
		count: 1,
	},
];

const PROVIDER_ANSI_LOCKED_PATCHES: readonly ExactPatch[] = [
	{
		before: 'lines.push(truncateToWidth(theme.fg("warning", `  ${entry.label} has no credentials configured`), width));',
		after: 'lines.push(truncateToWidth(theme.fg("warning", `  ${__zhompModelHubText("{provider} has no credentials configured", { provider: entry.label })}`), width));',
		count: 1,
	},
	{
		before: 'theme.fg("muted", `  Set ${envVars.join(" or ")} in your environment, or add a key in config.`)',
		after: 'theme.fg("muted", `  ${__zhompModelHubText("Set {envVars} in your environment, or add a key in config.", { envVars: envVars.join(" or ") })}`)',
		count: 1,
	},
	{
		before: 'theme.fg("muted", "  Add an API key for this provider in config.")',
		after: 'theme.fg("muted", `  ${__zhompModelHubText("Add an API key for this provider in config.")}`)',
		count: 1,
	},
	{
		before: 'theme.fg("dim", `  ${catalogCount} models in catalog:`)',
		after: 'theme.fg("dim", `  ${__zhompModelHubText("{count} models in catalog:", { count: String(catalogCount) })}`)',
		count: 1,
	},
];

const PROVIDER_ANSI_OAUTH_PATCHES: readonly ExactPatch[] = [
	{
		before: PROVIDER_ANSI_OAUTH_MARKER,
		after: 'theme.fg("accent", `  ${theme.nav.cursor} ${__zhompModelHubText("Log in with OAuth")} (${formatKeyHint("enter")})`)',
		count: 1,
	},
];

const LEGACY_1832_OAUTH_PATCHES: readonly ExactPatch[] = [
	{
		before: LEGACY_1832_OAUTH_MARKER,
		after: 'theme.fg("accent", `  ${theme.nav.cursor} ${__zhompModelHubText("Log in with OAuth")} (Enter)`)',
		count: 1,
	},
];

const LEGACY_STATUS_PATCHES: readonly ExactPatch[] = [
	{
		before: `theme.fg("accent", " New fallback chain — Enter picks the model it protects, Esc cancels")`,
		after: `theme.fg("accent", \` \${__zhompModelHubText("New fallback chain")} — Enter \${__zhompModelHubText("picks the model it protects")}, Esc \${__zhompModelHubText("cancels")}\`)`,
		count: 1,
	},
	{
		before: `\` \${verb} \${theme.bold(label)} — Enter picks the fallback model, Esc cancels\``,
		after: `\` \${__zhompModelHubText(verb)} \${theme.bold(label)} — Enter \${__zhompModelHubText("picks the fallback model")}, Esc \${__zhompModelHubText("cancels")}\``,
		count: 1,
	},
	{
		before: `theme.fg("accent", \` Assigning \${theme.bold(label)} — Enter assigns, Esc cancels\`)`,
		after: `theme.fg("accent", \` \${__zhompModelHubText("Assigning")} \${theme.bold(label)} — Enter \${__zhompModelHubText("assigns")}, Esc \${__zhompModelHubText("cancels")}\`)`,
		count: 1,
	},
	{
		before: `theme.fg("dim", \`\${cycleKey} cycle:\`)`,
		after: `theme.fg("dim", \`\${cycleKey} \${__zhompModelHubText("cycle:")}\`)`,
		count: 1,
	},
	{
		before: `theme.fg("dim", \`  \${cycleKey} cycle is empty — press c on a role to add it\`)`,
		after: `theme.fg("dim", \`  \${__zhompModelHubText("{cycle} cycle is empty — press {add} on a role to add it", { cycle: cycleKey, add: "c" })}\`)`,
		count: 1,
	},
];

const DESCRIBED_STATUS_PATCHES: readonly ExactPatch[] = [
	{
		before: `theme.fg("accent", \` New fallback chain — \${enter} picks the model it protects, \${cancel} cancels\`)`,
		after: `theme.fg("accent", \` \${__zhompModelHubText("New fallback chain")} — \${enter} \${__zhompModelHubText("picks the model it protects")}, \${cancel} \${__zhompModelHubText("cancels")}\`)`,
		count: 1,
	},
	{
		before: `\` \${verb} \${theme.bold(label)} — \${enter} picks the fallback model, \${cancel} cancels\``,
		after: `\` \${__zhompModelHubText(verb)} \${theme.bold(label)} — \${enter} \${__zhompModelHubText("picks the fallback model")}, \${cancel} \${__zhompModelHubText("cancels")}\``,
		count: 1,
	},
	{
		before: `theme.fg("accent", \` Assigning \${theme.bold(label)} — \${enter} assigns, \${cancel} cancels\`)`,
		after: `theme.fg("accent", \` \${__zhompModelHubText("Assigning")} \${theme.bold(label)} — \${enter} \${__zhompModelHubText("assigns")}, \${cancel} \${__zhompModelHubText("cancels")}\`)`,
		count: 1,
	},
	{
		before: `theme.fg("dim", \`\${cycleKey} cycle:\`)`,
		after: `theme.fg("dim", \`\${cycleKey} \${__zhompModelHubText("cycle:")}\`)`,
		count: 1,
	},
	{
		before: `theme.fg("dim", \`  \${cycleKey} cycle is empty — press \${formatKeyHint("c")} on a role to add it\`)`,
		after: `theme.fg("dim", \`  \${__zhompModelHubText("{cycle} cycle is empty — press {add} on a role to add it", { cycle: cycleKey, add: formatKeyHint("c") })}\`)`,
		count: 1,
	},
];

const LEGACY_FOOTER_PATCHES: readonly ExactPatch[] = [
	{
		before: `return \"Enter create + pick model · Esc cancel\";`,
		after: `return \`Enter \${__zhompModelHubText(\"create + pick model\")} · Esc \${__zhompModelHubText(\"cancel\")}\`;`,
		count: 1,
	},
	{
		before: `return \"←/→ choose · Enter assign/clear · Esc cancel\";`,
		after: `return \`←/→ \${__zhompModelHubText(\"choose\")} · Enter \${__zhompModelHubText(\"assign/clear\")} · Esc \${__zhompModelHubText(\"cancel\")}\`;`,
		count: 1,
	},
	{
		before: `return \"←/→ save scope · Enter choose · Esc cancel\";`,
		after: `return \`←/→ \${__zhompModelHubText(\"save scope\")} · Enter \${__zhompModelHubText(\"choose\")} · Esc \${__zhompModelHubText(\"cancel\")}\`;`,
		count: 1,
	},
	{
		before: `return \"←/→ thinking level · Enter apply · Esc keep\";`,
		after: `return \`←/→ \${__zhompModelHubText(\"thinking level\")} · Enter \${__zhompModelHubText(\"apply\")} · Esc \${__zhompModelHubText(\"keep\")}\`;`,
		count: 1,
	},
	{
		before: `return \"Enter/→ models · ↑/↓ providers · type to search · Alt+←/→ kind · Esc cancel\";`,
		after: `return "Enter/→ " + __zhompModelHubText("models") + " · ↑/↓ " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · Alt+←/→ " + __zhompModelHubText("kind") + " · Esc " + __zhompModelHubText("cancel");`,
		count: 1,
	},
	{
		before: `return \"Enter pick fallback · ↑/↓ models · ← providers · type to search · Alt+←/→ kind · Esc cancel\";`,
		after: `return "Enter " + __zhompModelHubText("pick fallback") + " · ↑/↓ " + __zhompModelHubText("models") + " · ← " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · Alt+←/→ " + __zhompModelHubText("kind") + " · Esc " + __zhompModelHubText("cancel");`,
		count: 1,
	},
	{
		before: `return \"Enter pick the protected model · ↑/↓ models · ← providers · type to search · Alt+←/→ kind · Esc cancel\";`,
		after: `return "Enter " + __zhompModelHubText("pick the protected model") + " · ↑/↓ " + __zhompModelHubText("models") + " · ← " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · Alt+←/→ " + __zhompModelHubText("kind") + " · Esc " + __zhompModelHubText("cancel");`,
		count: 1,
	},
	{
		before: `return \"Enter assign · ↑/↓ models · ← providers · type to search · Alt+←/→ kind · Esc cancel\";`,
		after: `return "Enter " + __zhompModelHubText("assign") + " · ↑/↓ " + __zhompModelHubText("models") + " · ← " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · Alt+←/→ " + __zhompModelHubText("kind") + " · Esc " + __zhompModelHubText("cancel");`,
		count: 1,
	},
	{
		before: `return \"↑/↓ providers · Enter/→ roles · Alt+←/→ tabs · Esc close\";`,
		after: `return \`↑/↓ \${__zhompModelHubText(\"providers\")} · Enter/→ \${__zhompModelHubText(\"roles\")} · Alt+←/→ \${__zhompModelHubText(\"tabs\")} · Esc \${__zhompModelHubText(\"close\")}\`;`,
		count: 1,
	},
	{
		before: `const thinking = editable ? \" · t thinking\" : \"\";`,
		after: `const thinking = editable ? \` · t \${__zhompModelHubText(\"thinking\")}\` : \"\";`,
		count: 1,
	},
	{
		before: `return \`↑/↓ rows · Enter replace · f add another · x remove\${thinking} · [/] reorder · ← providers\`;`,
		after: `return \`↑/↓ \${__zhompModelHubText(\"rows\")} · Enter \${__zhompModelHubText(\"replace\")} · f \${__zhompModelHubText(\"add another\")} · x \${__zhompModelHubText(\"remove\")}\${thinking} · [/] \${__zhompModelHubText(\"reorder\")} · ← \${__zhompModelHubText(\"providers\")}\`;`,
		count: 1,
	},
	{
		before: `return \"↑/↓ rows · Enter/f add fallback · x clear chain · ← providers\";`,
		after: `return \`↑/↓ \${__zhompModelHubText(\"rows\")} · Enter/f \${__zhompModelHubText(\"add fallback\")} · x \${__zhompModelHubText(\"clear chain\")} · ← \${__zhompModelHubText(\"providers\")}\`;`,
		count: 1,
	},
	{
		before: `return \"↑/↓ rows · Enter new model/provider fallback chain · ← providers\";`,
		after: `return \`↑/↓ \${__zhompModelHubText(\"rows\")} · Enter \${__zhompModelHubText(\"new model/provider fallback chain\")} · ← \${__zhompModelHubText(\"providers\")}\`;`,
		count: 1,
	},
	{
		before: `return \"↑/↓ rows · Enter pick · f fallback · x clear · t thinking · c cycle · [/] reorder · n new\";`,
		after: `return \`↑/↓ \${__zhompModelHubText(\"rows\")} · Enter \${__zhompModelHubText(\"pick\")} · f \${__zhompModelHubText(\"fallback\")} · x \${__zhompModelHubText(\"clear\")} · t \${__zhompModelHubText(\"thinking\")} · c \${__zhompModelHubText(\"cycle\")} · [/] \${__zhompModelHubText(\"reorder\")} · n \${__zhompModelHubText(\"new\")}\`;`,
		count: 1,
	},
	{
		before: `return entry.oauth ? \"Enter log in · ↑/↓ providers · Esc close\" : \"↑/↓ providers · Esc close\";`,
		after: `return entry.oauth ? \`Enter \${__zhompModelHubText(\"log in\")} · ↑/↓ \${__zhompModelHubText(\"providers\")} · Esc \${__zhompModelHubText(\"close\")}\` : \`↑/↓ \${__zhompModelHubText(\"providers\")} · Esc \${__zhompModelHubText(\"close\")}\`;`,
		count: 1,
	},
	{
		before: `const refresh = entry.kind === \"provider\" ? \" · F5 refresh\" : \"\";`,
		after: `const refresh = entry.kind === \"provider\" ? \` · F5 \${__zhompModelHubText(\"refresh\")}\` : \"\";`,
		count: 1,
	},
	{
		before: `return \`Enter/→ models · ↑/↓ providers · type to search · Alt+←/→ kind\${refresh} · Esc close\`;`,
		after: `return "Enter/→ " + __zhompModelHubText("models") + " · ↑/↓ " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · Alt+←/→ " + __zhompModelHubText("kind") + refresh + " · Esc " + __zhompModelHubText("close");`,
		count: 1,
	},
	{
		before: `return \`Enter assign roles · ↑/↓ models · ← providers · type to search · Alt+←/→ kind\${refresh} · Esc close\`;`,
		after: `return "Enter " + __zhompModelHubText("assign roles") + " · ↑/↓ " + __zhompModelHubText("models") + " · ← " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · Alt+←/→ " + __zhompModelHubText("kind") + refresh + " · Esc " + __zhompModelHubText("close");`,
		count: 1,
	},
	{
		before: `const label = theme.fg("accent", "New role name:");\n\t\t\tconst inputWidth = Math.max(8, Math.min(32, width - visibleWidth("New role name:") - 24));`,
		after: `const labelText = __zhompModelHubText("New role name:");\n\t\t\tconst label = theme.fg("accent", labelText);\n\t\t\tconst inputWidth = Math.max(8, Math.min(32, width - visibleWidth(labelText) - 24));`,
		count: 1,
	},
	{
		before: `theme.fg("dim", "(letters, digits, - and _)")`,
		after: `theme.fg("dim", __zhompModelHubText("(letters, digits, - and _)"))`,
		count: 1,
	},
];

const DESCRIBED_FOOTER_PATCHES: readonly ExactPatch[] = [
	{
		before: `return \`\${enter} save preset · \${cancel} cancel\`;`,
		after: `return \`\${enter} \${__zhompModelHubText(\"save preset\")} · \${cancel} \${__zhompModelHubText(\"cancel\")}\`;`,
		count: 1,
	},
	{
		before: `return \`\${enter} create + pick model · \${cancel} cancel\`;`,
		after: `return \`\${enter} \${__zhompModelHubText(\"create + pick model\")} · \${cancel} \${__zhompModelHubText(\"cancel\")}\`;`,
		count: 1,
	},
	{
		before: `return \`\${leftRight} choose · \${enter} assign/clear · \${cancel} cancel\`;`,
		after: `return \`\${leftRight} \${__zhompModelHubText(\"choose\")} · \${enter} \${__zhompModelHubText(\"assign/clear\")} · \${cancel} \${__zhompModelHubText(\"cancel\")}\`;`,
		count: 1,
	},
	{
		before: `return \`\${leftRight} save scope · \${enter} choose · \${cancel} cancel\`;`,
		after: `return \`\${leftRight} \${__zhompModelHubText(\"save scope\")} · \${enter} \${__zhompModelHubText(\"choose\")} · \${cancel} \${__zhompModelHubText(\"cancel\")}\`;`,
		count: 1,
	},
	{
		before: `return \`\${leftRight} thinking level · \${enter} apply · \${cancel} keep\`;`,
		after: `return \`\${leftRight} \${__zhompModelHubText(\"thinking level\")} · \${enter} \${__zhompModelHubText(\"apply\")} · \${cancel} \${__zhompModelHubText(\"keep\")}\`;`,
		count: 1,
	},
	{
		before: `return \`\${enterRight} models · \${upDown} providers · type to search · \${altLeftRight} kind · \${cancel} cancel\`;`,
		after: `return enterRight + " " + __zhompModelHubText("models") + " · " + upDown + " " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · " + altLeftRight + " " + __zhompModelHubText("kind") + " · " + cancel + " " + __zhompModelHubText("cancel");`,
		count: 1,
	},
	{
		before: `const browse = \`\${upDown} models · \${left} providers · type to search · \${altLeftRight} kind · \${cancel} cancel\`;`,
		after: `const browse = upDown + " " + __zhompModelHubText("models") + " · " + left + " " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · " + altLeftRight + " " + __zhompModelHubText("kind") + " · " + cancel + " " + __zhompModelHubText("cancel");`,
		count: 1,
	},
	{
		before: `return \`\${enter} pick fallback · \${browse}\`;`,
		after: `return \`\${enter} \${__zhompModelHubText(\"pick fallback\")} · \${browse}\`;`,
		count: 1,
	},
	{
		before: `return \`\${enter} pick the protected model · \${browse}\`;`,
		after: `return \`\${enter} \${__zhompModelHubText(\"pick the protected model\")} · \${browse}\`;`,
		count: 1,
	},
	{
		before: `return \`\${enter} assign · \${browse}\`;`,
		after: `return \`\${enter} \${__zhompModelHubText(\"assign\")} · \${browse}\`;`,
		count: 1,
	},
	{
		before: `const thinking = editable ? \` · \${formatKeyHint(\"t\")} thinking\` : \"\";`,
		after: `const thinking = editable ? \` · \${formatKeyHint(\"t\")} \${__zhompModelHubText(\"thinking\")}\` : \"\";`,
		count: 2,
	},
	{
		before: `return \`\${upDown} rows · \${formatKeyHints([\"enter\", \"f\"])} add fallback · \${formatKeyHint(\"x\")} clear chain · \${left} providers\`;`,
		after: `return \`\${upDown} \${__zhompModelHubText(\"rows\")} · \${formatKeyHints([\"enter\", \"f\"])} \${__zhompModelHubText(\"add fallback\")} · \${formatKeyHint(\"x\")} \${__zhompModelHubText(\"clear chain\")} · \${left} \${__zhompModelHubText(\"providers\")}\`;`,
		count: 1,
	},
	{
		before: `return \`\${upDown} rows · \${enter} new model/provider fallback chain · \${left} providers\`;`,
		after: `return \`\${upDown} \${__zhompModelHubText(\"rows\")} · \${enter} \${__zhompModelHubText(\"new model/provider fallback chain\")} · \${left} \${__zhompModelHubText(\"providers\")}\`;`,
		count: 1,
	},
	{
		before: `? \`\${enter} log in · \${upDown} providers · \${cancel} close\`\n\t\t\t\t: \`\${upDown} providers · \${cancel} close\`;`,
		after: `? \`\${enter} \${__zhompModelHubText(\"log in\")} · \${upDown} \${__zhompModelHubText(\"providers\")} · \${cancel} \${__zhompModelHubText(\"close\")}\`\n\t\t\t\t: \`\${upDown} \${__zhompModelHubText(\"providers\")} · \${cancel} \${__zhompModelHubText(\"close\")}\`;`,
		count: 1,
	},
	{
		before: `const refresh = entry.kind === \"provider\" ? \` · \${formatKeyHint(\"f5\")} refresh\` : \"\";`,
		after: `const refresh = entry.kind === \"provider\" ? \` · \${formatKeyHint(\"f5\")} \${__zhompModelHubText(\"refresh\")}\` : \"\";`,
		count: 1,
	},
	{
		before: `return \`\${enterRight} models · \${upDown} providers · type to search · \${altLeftRight} kind\${refresh} · \${cancel} close\`;`,
		after: `return enterRight + " " + __zhompModelHubText("models") + " · " + upDown + " " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · " + altLeftRight + " " + __zhompModelHubText("kind") + refresh + " · " + cancel + " " + __zhompModelHubText("close");`,
		count: 1,
	},
	{
		before: `return \`\${enter} assign roles · \${upDown} models · \${left} providers · type to search · \${altLeftRight} kind\${refresh} · \${cancel} close\`;`,
		after: `return enter + " " + __zhompModelHubText("assign roles") + " · " + upDown + " " + __zhompModelHubText("models") + " · " + left + " " + __zhompModelHubText("providers") + " · " + __zhompModelHubText("type to search") + " · " + altLeftRight + " " + __zhompModelHubText("kind") + refresh + " · " + cancel + " " + __zhompModelHubText("close");`,
		count: 1,
	},
];

const DESCRIBED_PRE_COMPACTION_FOOTER_PATCHES: readonly ExactPatch[] = [
	{
		before: `return \`\${upDown} rows · \${enter} replace · \${formatKeyHint("f")} add another · \${formatKeyHint("x")} remove\${thinking} · [/] reorder · \${left} providers\`;`,
		after: `return \`\${upDown} \${__zhompModelHubText("rows")} · \${enter} \${__zhompModelHubText("replace")} · \${formatKeyHint("f")} \${__zhompModelHubText("add another")} · \${formatKeyHint("x")} \${__zhompModelHubText("remove")}\${thinking} · [/] \${__zhompModelHubText("reorder")} · \${left} \${__zhompModelHubText("providers")}\`;`,
		count: 1,
	},
];

const DESCRIBED_COMPACTION_FOOTER_PATCHES: readonly ExactPatch[] = [
	{
		before: `return \`\${enter} \${compactionConfirmPending(strip) ? "accept" : "set"} compaction point · \${cancel} cancel\`;`,
		after: `return \`\${enter} \${__zhompModelHubText(compactionConfirmPending(strip) ? "accept compaction point" : "set compaction point")} · \${cancel} \${__zhompModelHubText("cancel")}\`;`,
		count: 1,
	},
	{
		before: `\${formatKeyHint("k")} compaction limit\``,
		after: `\${formatKeyHint("k")} \${__zhompModelHubText("compaction limit")}\``,
		count: 1,
	},
	{
		before: `return \`\${upDown} rows · \${enter} replace · \${formatKeyHint("f")} add another · \${formatKeyHint("x")} remove\${thinking}\${compaction} · [/] reorder · \${left} providers\`;`,
		after: `return \`\${upDown} \${__zhompModelHubText("rows")} · \${enter} \${__zhompModelHubText("replace")} · \${formatKeyHint("f")} \${__zhompModelHubText("add another")} · \${formatKeyHint("x")} \${__zhompModelHubText("remove")}\${thinking}\${compaction} · [/] \${__zhompModelHubText("reorder")} · \${left} \${__zhompModelHubText("providers")}\`;`,
		count: 1,
	},
];

const DESCRIBED_BASE_FOOTER_PATCHES: readonly ExactPatch[] = [
	{
		before: `return \`\${upDown} providers · \${enterRight} roles · \${altLeftRight} tabs · \${cancel} close\`;`,
		after: `return \`\${upDown} \${__zhompModelHubText("providers")} · \${enterRight} \${__zhompModelHubText("roles")} · \${altLeftRight} \${__zhompModelHubText("tabs")} · \${cancel} \${__zhompModelHubText("close")}\`;`,
		count: 1,
	},
	{
		before: `return \`\${upDown} rows · \${enter} pick · \${formatKeyHint("f")} fallback · \${formatKeyHint("x")} clear\${thinking} · \${formatKeyHint("c")} cycle · [/] reorder · \${formatKeyHint("n")} new\${savePreset}\`;`,
		after: `return \`\${upDown} \${__zhompModelHubText("rows")} · \${enter} \${__zhompModelHubText("pick")} · \${formatKeyHint("f")} \${__zhompModelHubText("fallback")} · \${formatKeyHint("x")} \${__zhompModelHubText("clear")}\${thinking} · \${formatKeyHint("c")} \${__zhompModelHubText("cycle")} · [/] \${__zhompModelHubText("reorder")} · \${formatKeyHint("n")} \${__zhompModelHubText("new")}\${savePreset}\`;`,
		count: 1,
	},
];

const DESCRIBED_PRESET_COMMON_FOOTER_PATCHES: readonly ExactPatch[] = [
	{
		before: `const presets =\n\t\t\t\t\tthis.#presets().names.length > 0 ? \` · \${formatKeyHints(["ctrl+left", "ctrl+right"])} preset\` : "";\n\t\t\t\treturn \`\${upDown} providers · \${enterRight} roles · \${altLeftRight} tabs\${presets} · \${cancel} close\`;`,
		after: `const presets =\n\t\t\t\t\tthis.#presets().names.length > 0 ? \` · \${formatKeyHints(["ctrl+left", "ctrl+right"])} \${__zhompModelHubText("preset")}\` : "";\n\t\t\t\treturn \`\${upDown} \${__zhompModelHubText("providers")} · \${enterRight} \${__zhompModelHubText("roles")} · \${altLeftRight} \${__zhompModelHubText("tabs")}\${presets} · \${cancel} \${__zhompModelHubText("close")}\`;`,
		count: 1,
	},
];

const DESCRIBED_PRESET_FOOTER_PATCHES: readonly ExactPatch[] = [
	...DESCRIBED_PRESET_COMMON_FOOTER_PATCHES,
	{
		before: `const switchPreset = this.#presets().names.length > 0 ? \` · \${formatKeyHints(["p", "shift+p"])} preset\` : "";\n\t\t\treturn \`\${upDown} rows · \${enter} pick · \${formatKeyHint("f")} fallback · \${formatKeyHint("x")} clear\${thinking} · \${formatKeyHint("c")} cycle · [/] reorder · \${formatKeyHint("n")} new\${savePreset}\${switchPreset}\`;`,
		after: `const switchPreset = this.#presets().names.length > 0 ? \` · \${formatKeyHints(["p", "shift+p"])} \${__zhompModelHubText("preset")}\` : "";\n\t\t\treturn \`\${upDown} \${__zhompModelHubText("rows")} · \${enter} \${__zhompModelHubText("pick")} · \${formatKeyHint("f")} \${__zhompModelHubText("fallback")} · \${formatKeyHint("x")} \${__zhompModelHubText("clear")}\${thinking} · \${formatKeyHint("c")} \${__zhompModelHubText("cycle")} · [/] \${__zhompModelHubText("reorder")} · \${formatKeyHint("n")} \${__zhompModelHubText("new")}\${savePreset}\${switchPreset}\`;`,
		count: 1,
	},
];

const DESCRIBED_COMPACTION_PRESET_FOOTER_PATCHES: readonly ExactPatch[] = [
	...DESCRIBED_PRESET_COMMON_FOOTER_PATCHES,
	{
		before: `const switchPreset = this.#presets().names.length > 0 ? \` · \${formatKeyHints(["p", "shift+p"])} preset\` : "";\n\t\t\treturn \`\${upDown} rows · \${enter} pick · \${formatKeyHint("f")} fallback · \${formatKeyHint("x")} clear\${thinking}\${compaction} · \${formatKeyHint("c")} cycle · [/] reorder · \${formatKeyHint("n")} new\${savePreset}\${switchPreset}\`;`,
		after: `const switchPreset = this.#presets().names.length > 0 ? \` · \${formatKeyHints(["p", "shift+p"])} \${__zhompModelHubText("preset")}\` : "";\n\t\t\treturn \`\${upDown} \${__zhompModelHubText("rows")} · \${enter} \${__zhompModelHubText("pick")} · \${formatKeyHint("f")} \${__zhompModelHubText("fallback")} · \${formatKeyHint("x")} \${__zhompModelHubText("clear")}\${thinking}\${compaction} · \${formatKeyHint("c")} \${__zhompModelHubText("cycle")} · [/] \${__zhompModelHubText("reorder")} · \${formatKeyHint("n")} \${__zhompModelHubText("new")}\${savePreset}\${switchPreset}\`;`,
		count: 1,
	},
];

const DESCRIBED_ONLY_PATCHES: readonly ExactPatch[] = [
	{
		before: `describeHubFrame(\n\t\t\t\"omp.overlay.model-hub\",\n\t\t\t\"Models\",`,
		after: `describeHubFrame(\n\t\t\t\"omp.overlay.model-hub\",\n\t\t\t__zhompModelHubText(\"Models\"),`,
		count: 1,
	},
	{
		before: `title: "Models",`,
		after: `title: __zhompModelHubText("Models"),`,
		count: 1,
	},
	{
		before: `noun: rolesView ? "roles" : "models",`,
		after: `noun: rolesView ? __zhompModelHubText("roles") : __zhompModelHubText("models"),`,
		count: 1,
	},
	{
		before: `label: \"Recent\",`,
		after: `label: __zhompModelHubText(\"Recent\"),`,
		count: 1,
	},
	{
		before: `head: "Model", format: "text", priority: 2`,
		after: `head: __zhompModelHubText("Model"), format: "text", priority: 2`,
		count: 1,
	},
	{
		before: `this.#emptyStateMessage()?.trim() ??\n\t\t\t\t\t(entry.kind === "provider" ? \`No models from \${entry.label} yet\` : "No models available in this scope"),`,
		after: `this.#emptyStateMessage()?.trim() ??\n\t\t\t\t\t(entry.kind === "provider"\n\t\t\t\t\t\t? __zhompModelHubText("No models from {provider} yet", { provider: entry.label })\n\t\t\t\t\t\t: this.#browser.query.trim()\n\t\t\t\t\t\t\t? __zhompModelHubText("No matching models")\n\t\t\t\t\t\t\t: __zhompModelHubText("No models available in this scope")),`,
		count: 1,
	},
	{
		before: `if (this.#assignmentPending) return \"Applying model…\";`,
		after: `if (this.#assignmentPending) return __zhompModelHubText(\"Applying model…\");`,
		count: 1,
	},
	{
		before: `if (assigning.kind === \"fallbackKey\") return \"New fallback chain — pick the model it protects\";`,
		after: `if (assigning.kind === \"fallbackKey\") return __zhompModelHubText(\"New fallback chain — pick the model it protects\");`,
		count: 1,
	},
	{
		before: `return [span(\`\${verb} \`), span(label, "strong")];`,
		after: `return [span(\`\${__zhompModelHubText(verb)} \`), span(label, "strong")];`,
		count: 1,
	},
	{
		before: `return \"Cleared roles fall back to auto-selection\";`,
		after: `return __zhompModelHubText(\"Cleared roles fall back to auto-selection\");`,
		count: 1,
	},
	{
		before: `items.push({ id, label: \"New role…\", icon: \"plus\", tone: \"muted\" });`,
		after: `items.push({ id, label: __zhompModelHubText(\"New role…\"), icon: \"plus\", tone: \"muted\" });`,
		count: 1,
	},
	{
		before: `items.push({ id, label: \"New fallback chain…\", icon: \"plus\", tone: \"muted\" });`,
		after: `items.push({ id, label: __zhompModelHubText(\"New fallback chain…\"), icon: \"plus\", tone: \"muted\" });`,
		count: 1,
	},
	{
		before: `items.push({ id, label: row.role, mono: true, icon: \"git-branch\", detail: \"fallback chain\" });`,
		after: `items.push({ id, label: row.role, mono: true, icon: \"git-branch\", detail: __zhompModelHubText(\"fallback chain\") });`,
		count: 1,
	},
	{
		before: `detail: \`fallback \${row.chainIndex + 1}\``,
		after: `detail: \`\${__zhompModelHubText(\"fallback\")} \${row.chainIndex + 1}\``,
		count: 1,
	},
	{
		before: `{ k: [span(\"Role\", \"muted\")], v: info.name },`,
		after: `{ k: [span(__zhompModelHubText(\"Role\"), \"muted\")], v: info.name },`,
		count: 1,
	},
	{
		before: `text([span(\"Not assigned; no available model fits this role.\", \"muted\")], { wrap: \"word\" }),`,
		after: `text([span(__zhompModelHubText(\"Not assigned; no available model fits this role.\"), \"muted\")], { wrap: \"word\" }),`,
		count: 1,
	},
	{
		before: `text(\"New role\", { role: \"omp.picker.title\" }),`,
		after: `text(__zhompModelHubText(\"New role\"), { role: \"omp.picker.title\" }),`,
		count: 1,
	},
	{
		before: `text([span(\"Name a custom role, then pick the model it runs on.\", \"muted\")], { wrap: \"word\" }),`,
		after: `text([span(__zhompModelHubText(\"Name a custom role, then pick the model it runs on.\"), \"muted\")], { wrap: \"word\" }),`,
		count: 1,
	},
	{
		before: `text(\"New fallback chain\", { role: \"omp.picker.title\" }),`,
		after: `text(__zhompModelHubText(\"New fallback chain\"), { role: \"omp.picker.title\" }),`,
		count: 1,
	},
	{
		before: `text([span(\"Pick the model (or provider) a new retry fallback chain protects.\", \"muted\")], {`,
		after: `text([span(__zhompModelHubText(\"Pick the model (or provider) a new retry fallback chain protects.\"), \"muted\")], {`,
		count: 1,
	},
	{
		before: `const keys = (label: string, ...ids: KeyName[]): NativeHint => ({ keys: ids, label });`,
		after: `const keys = (label: string, ...ids: KeyName[]): NativeHint => ({ keys: ids, label: __zhompModelHubText(label) });`,
		count: 1,
	},
	{
		before: `const cancel = (label: string) => actionHint(\"tui.select.cancel\", label);`,
		after: `const cancel = (label: string) => actionHint(\"tui.select.cancel\", __zhompModelHubText(label));`,
		count: 1,
	},
	{
		before: `const upDown = (label: string) => actionHint([\"tui.select.up\", \"tui.select.down\"], label);`,
		after: `const upDown = (label: string) => actionHint([\"tui.select.up\", \"tui.select.down\"], __zhompModelHubText(label));`,
		count: 1,
	},
	{
		before: `span(strip.purpose === "preset" ? "Preset name " : "New role name ", "muted"),`,
		after: `span(strip.purpose === "preset" ? __zhompModelHubText("Preset name ") : __zhompModelHubText("New role name "), "muted"),`,
		count: 1,
	},
	{
		before: `theme.fg("dim", "(letters, digits, - and _)")`,
		after: `theme.fg("dim", __zhompModelHubText("(letters, digits, - and _)"))`,
		count: 1,
	},
	{
		before: `const cancel = (label: string): TspPickerAction => ({ ...CLOSE_ACTION, label });`,
		after: `const cancel = (label: string): TspPickerAction => ({ ...CLOSE_ACTION, label: __zhompModelHubText(label) });`,
		count: 1,
	},
	{
		before: `strip.purpose === "preset" ? "Save preset" : "Create role"`,
		after: `strip.purpose === "preset" ? __zhompModelHubText("Save preset") : __zhompModelHubText("Create role")`,
		count: 1,
	},
	{
		before: `strip.kind === "thinking" ? "Apply" : strip.kind === "scope" ? "Save to scope" : "Assign / clear"`,
		after: `strip.kind === "thinking" ? __zhompModelHubText("Apply") : strip.kind === "scope" ? __zhompModelHubText("Save to scope") : __zhompModelHubText("Assign / clear")`,
		count: 1,
	},
	{
		before: `pickerAction("refresh", "Refresh provider", "f5")`,
		after: `pickerAction("refresh", __zhompModelHubText("Refresh provider"), "f5")`,
		count: 1,
	},
	{
		before: `pickerAction("assign", label, "enter", { primary: true })`,
		after: `pickerAction("assign", __zhompModelHubText(label), "enter", { primary: true })`,
		count: 1,
	},
	{
		before: `"Assign role",`,
		after: `__zhompModelHubText("Assign role"),`,
		count: 1,
	},
	{
		before: `disabled: "No model selected"`,
		after: `disabled: __zhompModelHubText("No model selected")`,
		count: 1,
	},
	{
		before: `span(strip.kind === "thinking" ? "Thinking for " : "Save ", "muted"),`,
		after: `span(strip.kind === "thinking" ? __zhompModelHubText("Thinking for ") : __zhompModelHubText("Save "), "muted"),`,
		count: 1,
	},
	{
		before: `span(" to", "muted")`,
		after: `span(__zhompModelHubText(" to"), "muted")`,
		count: 2,
	},
	{
		before: `open("chains", "Model fallback chains")`,
		after: `open("chains", __zhompModelHubText("Model fallback chains"))`,
		count: 1,
	},
		{
			before: `const savePreset = this.#callbacks.onSavePreset ? \` · \${formatKeyHint("s")} save preset\` : "";`,
			after: `const savePreset = this.#callbacks.onSavePreset ? \` · \${formatKeyHint("s")} \${__zhompModelHubText("save preset")}\` : "";`,
			count: 1,
		},
		{
			before: `span("Applying model…", "accent")`,
			after: `span(__zhompModelHubText("Applying model…"), "accent")`,
			count: 1,
		},
		{
			before: `spans = [span("New fallback chain — pick the model it protects", "accent")];`,
			after: `spans = [span(__zhompModelHubText("New fallback chain — pick the model it protects"), "accent")];`,
			count: 1,
		},
		{
			before: `spans = [span(\`\${verb} \`, "accent"), span(label, "accent strong")];`,
			after: `spans = [span(__zhompModelHubText(verb) + " ", "accent"), span(label, "accent strong")];`,
			count: 1,
		},
		{
			before: `span(\"Model roles — \", \"muted\"),`,
			after: `span(__zhompModelHubText(\"Model roles — \"), \"muted\"),`,
			count: 1,
		},
		{
			before: `span(\" adds a retry fallback, cleared roles fall back to auto-selection\", \"muted\"),`,
			after: `span(__zhompModelHubText(\" adds a retry fallback, cleared roles fall back to auto-selection\"), \"muted\"),`,
			count: 1,
		},
		{
			before: `text([span(\"Roles:\", \"dim\")]),`,
			after: `text([span(__zhompModelHubText(\"Roles:\"), \"dim\")]),`,
			count: 1,
		},
	{
		before: 'text([span("Kind:", "dim")]),',
		after: 'text([span(__zhompModelHubText("Kind:"), "dim")]),',
		count: 1,
	},
	{
		before: '{ items: MODEL_KIND_TABS.map(kind => ({ id: kind, label: kind })), active: this.#modelKindTab },',
		after: '{ items: MODEL_KIND_TABS.map(kind => ({ id: kind, label: kind === "all" ? __zhompModelHubText("All") : kind })), active: this.#modelKindTab },',
		count: 1,
	},
	{
		before: 'items: ROLE_TABS.map(tab => ({ id: tab, label: tab === "kind" ? "kinds" : tab }))',
		after: 'items: ROLE_TABS.map(tab => ({ id: tab, label: tab === "all" ? __zhompModelHubText("All") : tab === "chat" ? __zhompModelHubText("Chat") : __zhompModelHubText("Kinds") }))',
		count: 1,
	},
	{
		before: 'label: tab === "all" ? "All" : tab === "chat" ? "Chat" : "Kinds",',
		after: 'label: tab === "all" ? __zhompModelHubText("All") : tab === "chat" ? __zhompModelHubText("Chat") : __zhompModelHubText("Kinds"),',
		count: 1,
	},
	{
		before: '{ id: "thinking", head: "Thinking", format: "dim", priority: 1 },',
		after: '{ id: "thinking", head: __zhompModelHubText("Thinking"), format: "dim", priority: 1 },',
		count: 1,
	},
	{
		before: 'node("section", { head: "Fallback chain" }, [',
		after: 'node("section", { head: __zhompModelHubText("Fallback chain") }, [',
		count: 1,
	},
	{
		before: 'k: [span("Thinking", "muted")],',
		after: 'k: [span(__zhompModelHubText("Thinking"), "muted")],',
		count: 1,
	},
	{
		before: '{ k: [span("Source", "muted")],',
		after: '{ k: [span(__zhompModelHubText("Source"), "muted")],',
		count: 1,
	},
	{
		before: 'open(this.#roleTab === "kind" ? "kind" : "chat", this.#roleTab === "kind" ? "Kind roles" : "Chat roles");',
		after: 'open(this.#roleTab === "kind" ? "kind" : "chat", this.#roleTab === "kind" ? __zhompModelHubText("Kind roles") : __zhompModelHubText("Chat roles"));',
		count: 1,
	},
	{
		before: 'open("kind", "Kind roles");',
		after: 'open("kind", __zhompModelHubText("Kind roles"));',
		count: 1,
	},
	{
		before: 'label: MODEL_KIND_LABELS[kind],',
		after: 'label: kind === "all" ? __zhompModelHubText("All") : MODEL_KIND_LABELS[kind],',
		count: 1,
	},
	{
		before: 'placeholder: "Search models…",',
		after: 'placeholder: __zhompModelHubText("Search models…"),',
		count: 1,
	},
	{
		before: `rest: entry.kind === "provider" ? entry.label : query ? "Matches" : "All models",`,
		after: `rest: entry.kind === "provider" ? entry.label : query ? __zhompModelHubText("Matches") : __zhompModelHubText("All models"),`,
		count: 1,
	},
	{
		before: 'spans = [span(`${entry.label} · not configured`, "muted")];',
		after: 'spans = [span(`${entry.label} · ${__zhompModelHubText("not configured")}`, "muted")];',
		count: 1,
	},
	{
		before: '{ label: [span(`${entry.label} · refreshing model list…`, "muted")] },',
		after: '{ label: [span(`${entry.label} · ${__zhompModelHubText("refreshing model list…")}`, "muted")] },',
		count: 1,
	},
	{
		before: 'spans = [span(`${entry.label} · ${entry.annotation ?? "0"} models${scopedSuffix}`, "muted")];',
		after: 'spans = [span(`${entry.label} · ${__zhompModelHubText("{count} models", { count: entry.annotation ?? "0" })}${scopedSuffix}`, "muted")];',
		count: 1,
	},
	{
		before: 'return `${entry.label} · refreshing model list…`;',
		after: 'return `${entry.label} · ${__zhompModelHubText("refreshing model list…")}`;',
		count: 1,
	},
	{
		before: 'text([span(`${entry.label} has no credentials configured`, "warning")], { wrap: "word" }),',
		after: 'text([span(__zhompModelHubText("{provider} has no credentials configured", { provider: entry.label }), "warning")], { wrap: "word" }),',
		count: 1,
	},
	{
		before: '`Set ${envVars.join(" or ")} in your environment, or add a key in config.`',
		after: '__zhompModelHubText("Set {envVars} in your environment, or add a key in config.", { envVars: envVars.join(" or ") })',
		count: 2,
	},
	{
		before: '"Add an API key for this provider in config."',
		after: '__zhompModelHubText("Add an API key for this provider in config.")',
		count: 2,
	},
	{
		before: 'span("Log in with OAuth", "accent")',
		after: 'span(__zhompModelHubText("Log in with OAuth"), "accent")',
		count: 1,
	},
	{
		before: '{ head: [span(`${catalogCount} models in catalog`, "dim")] }',
		after: '{ head: [span(__zhompModelHubText("{count} models in catalog", { count: String(catalogCount) }), "dim")] }',
		count: 1,
	},
	{
		before: 'group: "Not signed in",',
		after: 'group: __zhompModelHubText("Not signed in"),',
		count: 1,
	},
	{
		before: '? "Sign in with /login"',
		after: '? __zhompModelHubText("Sign in with /login")',
		count: 1,
	},
	{
		before: '`Set ${envVars.join(" or ")} to sign in`',
		after: '__zhompModelHubText("Set {envVars} to sign in", { envVars: envVars.join(" or ") })',
		count: 1,
	},
	{
		before: '"Add an API key in config to sign in"',
		after: '__zhompModelHubText("Add an API key in config to sign in")',
		count: 1,
	},
	{
		before: 'return `${entry.label} has no credentials configured. ${how}`;',
		after: 'return `${__zhompModelHubText("{provider} has no credentials configured", { provider: entry.label })}. ${how}`;',
		count: 1,
	},
	{
		before: '{ head: `${catalogCount} models in catalog` }',
		after: '{ head: __zhompModelHubText("{count} models in catalog", { count: String(catalogCount) }) }',
		count: 1,
	},
	{
		before: 'text: `cycle ${cycleIndex + 1}`',
		after: 'text: __zhompModelHubText("cycle {count}", { count: String(cycleIndex + 1) })',
		count: 1,
	},
	{
		before: 'title: `Stop ${cycleIndex + 1} of the quick-switch cycle`',
		after: 'title: __zhompModelHubText("Stop {count} of the quick-switch cycle", { count: String(cycleIndex + 1) })',
		count: 1,
	},
	{
		before: 'if (this.#assignmentPending) return [CLOSE_ACTION];',
		after: `const close = (): TspPickerAction => ({ ...CLOSE_ACTION, label: __zhompModelHubText("Close") });\n\t\tif (this.#assignmentPending) return [close()];`,
		count: 1,
	},
	{
		before: 'return compact([...actions, CLOSE_ACTION]);',
		after: 'return compact([...actions, close()]);',
		count: 1,
	},
	{
		before: 'pickerAction("login", "Log in", "enter", { primary: true }), CLOSE_ACTION]',
		after: 'pickerAction("login", __zhompModelHubText("Log in"), "enter", { primary: true }), close()]',
		count: 1,
	},
	{
		before: ': [CLOSE_ACTION];',
		after: ': [close()];',
		count: 1,
	},
	{
		before: 'this.#browser.query.length > 0 ? cancel("Clear search") : CLOSE_ACTION,',
		after: 'this.#browser.query.length > 0 ? cancel("Clear search") : close(),',
		count: 1,
	},
];

const DESCRIBED_PRE_COMPACTION_ONLY_PATCHES: readonly ExactPatch[] = [
	{
		before: `const labelText = preset ? "Preset name:" : "New role name:";`,
		after: `const labelText = preset ? __zhompModelHubText("Preset name:") : __zhompModelHubText("New role name:");`,
		count: 1,
	},
	{
		before: `pickerAction(\`roles:\${action}\`, label, key, primary ? { primary: true } : undefined);`,
		after: `pickerAction(\`roles:\${action}\`, __zhompModelHubText(label), key, primary ? { primary: true } : undefined);`,
		count: 1,
	},
];

const DESCRIBED_COMPACTION_ONLY_PATCHES: readonly ExactPatch[] = [
	{
		before: `const labelText =
				strip.purpose === "compaction"
					? \`\${strip.model.id} limit:\`
					: strip.purpose === "preset"
						? "Preset name:"
						: "New role name:";`,
		after: `const labelText =
				strip.purpose === "compaction"
					? \`\${strip.model.id} \${__zhompModelHubText("limit:")}\`
					: strip.purpose === "preset"
						? __zhompModelHubText("Preset name:")
						: __zhompModelHubText("New role name:");`,
		count: 1,
	},
	{
		before: `\`roles:\${action}\`,\n\t\t\t\t\tlabel,`,
		after: `\`roles:\${action}\`,\n\t\t\t\t\t__zhompModelHubText(label),`,
		count: 1,
	},
	{
		before: `compactionConfirmPending(strip) ? "Accept compaction point" : "Set compaction point"`,
		after: `__zhompModelHubText(compactionConfirmPending(strip) ? "Accept compaction point" : "Set compaction point")`,
		count: 1,
	},
	{
		before: `span(" limit ", "muted"),`,
		after: `span(__zhompModelHubText(" limit "), "muted"),`,
		count: 1,
	},
	{
		before: `return { text: COMPACTION_INPUT_HINT, style: "dim" };`,
		after: `return { text: __zhompModelHubText(COMPACTION_INPUT_HINT), style: "dim" };`,
		count: 1,
	},
];

const DESCRIBED_PRESET_UI_PATCHES: readonly ExactPatch[] = [
	{
		before: `theme.fg("dim", "Preset:")`,
		after: `theme.fg("dim", __zhompModelHubText("Preset:"))`,
		count: 1,
	},
	{
		before: `theme.fg("muted", "custom")`,
		after: `theme.fg("muted", __zhompModelHubText("custom"))`,
		count: 1,
	},
	{
		before: `span("Preset ", "muted")`,
		after: `span(__zhompModelHubText("Preset "), "muted")`,
		count: 1,
	},
	{
		before: `span(presets.active, "strong") : span("custom", "muted")`,
		after: `span(presets.active, "strong") : span(__zhompModelHubText("custom"), "muted")`,
		count: 1,
	},
	{
		before: `" · Cleared roles fall back to auto-selection"`,
		after: `\` · \${__zhompModelHubText("Cleared roles fall back to auto-selection")}\``,
		count: 1,
	},
];

const JSX_PATCHES: readonly ExactPatch[] = [
	{ before: "\"Model\"", after: "__zhompModelHubText(\"Model\")", count: 1 },
	{ before: "\"Thinking\"", after: "__zhompModelHubText(\"Thinking\")", count: 4 },
	{ before: "\"Roles\"", after: "__zhompModelHubText(\"Roles\")", count: 1 },
	{ before: "\"All models\"", after: "__zhompModelHubText(\"All models\")", count: 2 },
	{ before: "\"Recent\"", after: "__zhompModelHubText(\"Recent\")", count: 1 },
	{ before: "\"Not signed in\"", after: "__zhompModelHubText(\"Not signed in\")", count: 1 },
	{ before: "\"Sign in with /login\"", after: "__zhompModelHubText(\"Sign in with /login\")", count: 1 },
	{ before: "\"Add an API key in config to sign in\"", after: "__zhompModelHubText(\"Add an API key in config to sign in\")", count: 1 },
	{ before: "\"Providers\"", after: "__zhompModelHubText(\"Providers\")", count: 1 },
	{ before: "\"Accept compaction point\"", after: "__zhompModelHubText(\"Accept compaction point\")", count: 1 },
	{ before: "\"Set compaction point\"", after: "__zhompModelHubText(\"Set compaction point\")", count: 1 },
	{ before: "\"Save preset\"", after: "__zhompModelHubText(\"Save preset\")", count: 2 },
	{ before: "\"Create role\"", after: "__zhompModelHubText(\"Create role\")", count: 1 },
	{ before: "\"Apply\"", after: "__zhompModelHubText(\"Apply\")", count: 1 },
	{ before: "\"Save to scope\"", after: "__zhompModelHubText(\"Save to scope\")", count: 1 },
	{ before: "\"Assign / clear\"", after: "__zhompModelHubText(\"Assign / clear\")", count: 1 },
	{ before: "\"Keep\"", after: "__zhompModelHubText(\"Keep\")", count: 1 },
	{ before: "\"Cancel\"", after: "__zhompModelHubText(\"Cancel\")", count: 2 },
	{ before: "\"Refresh provider\"", after: "__zhompModelHubText(\"Refresh provider\")", count: 1 },
	{ before: "\"Manage access\"", after: "__zhompModelHubText(\"Manage access\")", count: 1 },
	{ before: "\"Pick fallback\"", after: "__zhompModelHubText(\"Pick fallback\")", count: 1 },
	{ before: "\"Pick protected model\"", after: "__zhompModelHubText(\"Pick protected model\")", count: 1 },
	{ before: "\"Assign\"", after: "__zhompModelHubText(\"Assign\")", count: 1 },
	{ before: "\"Compaction limit\"", after: "__zhompModelHubText(\"Compaction limit\")", count: 1 },
	{ before: "\"Pick model\"", after: "__zhompModelHubText(\"Pick model\")", count: 1 },
	{ before: "\"Add fallback\"", after: "__zhompModelHubText(\"Add fallback\")", count: 2 },
	{ before: "\"Clear\"", after: "__zhompModelHubText(\"Clear\")", count: 1 },
	{ before: "\"Leave cycle\"", after: "__zhompModelHubText(\"Leave cycle\")", count: 1 },
	{ before: "\"Add to cycle\"", after: "__zhompModelHubText(\"Add to cycle\")", count: 1 },
	{ before: "text=\"New role\"", after: "text={__zhompModelHubText(\"New role\")}", count: 1 },
	{ before: "action(\"new\", \"New role\", \"n\")", after: "action(\"new\", __zhompModelHubText(\"New role\"), \"n\")", count: 1 },
	{ before: "action(\"pick\", \"New role\", \"enter\", true)", after: "action(\"pick\", __zhompModelHubText(\"New role\"), \"enter\", true)", count: 1 },
	{ before: "\"Next preset\"", after: "__zhompModelHubText(\"Next preset\")", count: 1 },
	{ before: "\"Replace\"", after: "__zhompModelHubText(\"Replace\")", count: 1 },
	{ before: "\"Add another\"", after: "__zhompModelHubText(\"Add another\")", count: 1 },
	{ before: "\"Remove\"", after: "__zhompModelHubText(\"Remove\")", count: 1 },
	{ before: "\"Earlier\"", after: "__zhompModelHubText(\"Earlier\")", count: 1 },
	{ before: "\"Later\"", after: "__zhompModelHubText(\"Later\")", count: 1 },
	{ before: "\"Clear chain\"", after: "__zhompModelHubText(\"Clear chain\")", count: 1 },
	{ before: "text=\"New fallback chain\"", after: "text={__zhompModelHubText(\"New fallback chain\")}", count: 1 },
	{ before: "action(\"pick\", \"New fallback chain\", \"enter\", true)", after: "action(\"pick\", __zhompModelHubText(\"New fallback chain\"), \"enter\", true)", count: 1 },
	{ before: "\"Log in\"", after: "__zhompModelHubText(\"Log in\")", count: 1 },
	{ before: "\"Assign role\"", after: "__zhompModelHubText(\"Assign role\")", count: 1 },
	{ before: "\"No model selected\"", after: "__zhompModelHubText(\"No model selected\")", count: 1 },
	{ before: "\" limit \"", after: "__zhompModelHubText(\" limit \")", count: 1 },
	{ before: "\"Preset name \"", after: "__zhompModelHubText(\"Preset name \")", count: 1 },
	{ before: "\"New role name \"", after: "__zhompModelHubText(\"New role name \")", count: 1 },
	{ before: "\"Assign \"", after: "__zhompModelHubText(\"Assign \")", count: 1 },
	{ before: "\" to\"", after: "__zhompModelHubText(\" to\")", count: 2 },
	{ before: "\"Thinking for \"", after: "__zhompModelHubText(\"Thinking for \")", count: 1 },
	{ before: "\"Save \"", after: "__zhompModelHubText(\"Save \")", count: 1 },
	{ before: "\"New role…\"", after: "__zhompModelHubText(\"New role…\")", count: 1 },
	{ before: "\"New fallback chain…\"", after: "__zhompModelHubText(\"New fallback chain…\")", count: 2 },
	{ before: "\"fallback chain\"", after: "__zhompModelHubText(\"fallback chain\")", count: 1 },
	{ before: "\"Kind roles\"", after: "__zhompModelHubText(\"Kind roles\")", count: 2 },
	{ before: "\"Chat roles\"", after: "__zhompModelHubText(\"Chat roles\")", count: 1 },
	{ before: "\"Model fallback chains\"", after: "__zhompModelHubText(\"Model fallback chains\")", count: 1 },
	{ before: "\"Role\"", after: "__zhompModelHubText(\"Role\")", count: 1 },
	{ before: "\"Source\"", after: "__zhompModelHubText(\"Source\")", count: 1 },
	{ before: "\"auto-selected\"", after: "__zhompModelHubText(\"auto-selected\")", count: 1 },
	{ before: "\"configured\"", after: "__zhompModelHubText(\"configured\")", count: 1 },
	{ before: "\"Not assigned; no available model fits this role.\"", after: "__zhompModelHubText(\"Not assigned; no available model fits this role.\")", count: 1 },
	{ before: "\"Name a custom role, then pick the model it runs on.\"", after: "__zhompModelHubText(\"Name a custom role, then pick the model it runs on.\")", count: 1 },
	{ before: "\"Pick the model (or provider) a new retry fallback chain protects.\"", after: "__zhompModelHubText(\"Pick the model (or provider) a new retry fallback chain protects.\")", count: 1 },
	{ before: "\"Applying model…\"", after: "__zhompModelHubText(\"Applying model…\")", count: 1 },
	{ before: "\"New fallback chain — pick the model it protects\"", after: "__zhompModelHubText(\"New fallback chain — pick the model it protects\")", count: 1 },
	{ before: "\"Assigning\"", after: "__zhompModelHubText(\"Assigning\")", count: 1 },
	{ before: "\"Adding fallback for\"", after: "__zhompModelHubText(\"Adding fallback for\")", count: 1 },
	{ before: "\"Replacing fallback of\"", after: "__zhompModelHubText(\"Replacing fallback of\")", count: 1 },
	{ before: "\"Off for this account · \"", after: "__zhompModelHubText(\"Off for this account · \")", count: 1 },
	{ before: "\"On · \"", after: "__zhompModelHubText(\"On · \")", count: 1 },
	{ before: "\"Preset \"", after: "__zhompModelHubText(\"Preset \")", count: 1 },
	{ before: "\"custom\"", after: "__zhompModelHubText(\"custom\")", count: 1 },
	{ before: "\" · --models scope\"", after: "__zhompModelHubText(\" · --models scope\")", count: 1 },
	{ before: "\" · Cleared roles fall back to auto-selection\"", after: "__zhompModelHubText(\" · Cleared roles fall back to auto-selection\")", count: 1 },
	{ before: "\"--models scope\"", after: "__zhompModelHubText(\"--models scope\")", count: 1 },
	{ before: "\"Cleared roles fall back to auto-selection\"", after: "__zhompModelHubText(\"Cleared roles fall back to auto-selection\")", count: 1 },
	{ before: "\"Models\"", after: "__zhompModelHubText(\"Models\")", count: 1 },
	{ before: "\"Search models…\"", after: "__zhompModelHubText(\"Search models…\")", count: 1 },
	{ before: "\"All\"", after: "__zhompModelHubText(\"All\")", count: 1 },
	{ before: "\"Chat\"", after: "__zhompModelHubText(\"Chat\")", count: 1 },
	{ before: "\"Kinds\"", after: "__zhompModelHubText(\"Kinds\")", count: 1 },
	{ before: "\"Matches\"", after: "__zhompModelHubText(\"Matches\")", count: 1 },
	{ before: "\"No models available in this scope\"", after: "__zhompModelHubText(\"No models available in this scope\")", count: 1 },
	{ before: "head=\"Fallback chain\"", after: "head={__zhompModelHubText(\"Fallback chain\")}", count: 1 },
	{ before: "noun: rolesView ? \"roles\" : \"models\"", after: "noun: rolesView ? __zhompModelHubText(\"roles\") : __zhompModelHubText(\"models\")", count: 1 },
	{ before: "`Set ${envVars.join(\" or \")} to sign in`", after: "__zhompModelHubText(\"Set {envVars} to sign in\", { envVars: envVars.join(__zhompModelHubText(\" or \")) })", count: 1 },
	{ before: "`fallback ${row.chainIndex + 1}`", after: "`${__zhompModelHubText(\"fallback\")} ${row.chainIndex + 1}`", count: 1 },
	{ before: "`auto → ${selector}`", after: "__zhompModelHubText(\"auto → {selector}\", { selector })", count: 1 },
	{ before: "`cycle ${stop + 1}`", after: "__zhompModelHubText(\"cycle {count}\", { count: String(stop + 1) })", count: 1 },
	{ before: "`Stop ${stop + 1} of the quick-switch cycle`", after: "__zhompModelHubText(\"Stop {count} of the quick-switch cycle\", { count: String(stop + 1) })", count: 1 },
	{ before: "`${count} models in catalog`", after: "__zhompModelHubText(\"{count} models in catalog\", { count: String(count) })", count: 1 },
	{ before: "`${entry.label} · refreshing model list…`", after: "`${entry.label} · ${__zhompModelHubText(\"refreshing model list…\")}`", count: 1 },
	{ before: "`F6 manages access at ${manageUrl}`", after: "__zhompModelHubText(\"F6 manages access at {url}\", { url: manageUrl })", count: 1 },
	{ before: "`No models from ${entry.label} yet`", after: "__zhompModelHubText(\"No models from {provider} yet\", { provider: entry.label })", count: 1 },
	{ before: "strip.chips.every(chip => chip.label.startsWith(\"for \"))", after: "strip.chips.every(chip => (chip.action === \"fallbackModel\" || chip.action === \"fallbackProvider\") && chip.label === __zhompModelHubText(\"for {target}\", { target: chip.action === \"fallbackModel\" ? strip.item.selector : `${strip.item.model.provider}/*` }))", count: 1 },
	{ before: "t: \"New fallback chain\"", after: "t: __zhompModelHubText(\"New fallback chain\")", count: 1 },
];

const JSX_ACTION_PATCHES: readonly ExactPatch[] = [
	{ before: "\"Clear search\"", after: "__zhompModelHubText(\"Clear search\")", count: 1 },
	{ before: "closeAction()", after: "closeAction(__zhompModelHubText(\"Close\"))", count: 5 },
];

const JSX_ICON_ACTION_PATCHES: readonly ExactPatch[] = [
	{ before: "\"Set icon\"", after: "__zhompModelHubText(\"Set icon\")", count: 1 },
	{ before: "closeAction()", after: "closeAction(__zhompModelHubText(\"Close\"))", count: 3 },
	{
		before: "closeAction(hub.browser.query.length > 0 ? \"Clear search\" : undefined)",
		after: "closeAction(hub.browser.query.length > 0 ? __zhompModelHubText(\"Clear search\") : __zhompModelHubText(\"Close\"))",
		count: 1,
	},
];

const JSX_STATE_PATCHES: readonly ExactPatch[] = [
	{ before: "\"All\"", after: "__zhompModelHubText(\"All\")", count: 1 },
	{ before: "chat: \"Chat\"", after: "chat: __zhompModelHubText(\"Chat\")", count: 1 },
	{ before: "tiny: \"Tiny\"", after: "tiny: __zhompModelHubText(\"Tiny\")", count: 1 },
	{ before: "image: \"Image\"", after: "image: __zhompModelHubText(\"Image\")", count: 1 },
	{ before: "search: \"Search\"", after: "search: __zhompModelHubText(\"Search\")", count: 1 },
	{ before: "judge: \"Judge\"", after: "judge: __zhompModelHubText(\"Judge\")", count: 1 },
	{ before: "embedding: \"Embedding\"", after: "embedding: __zhompModelHubText(\"Embedding\")", count: 1 },
	{ before: "rerank: \"Rerank\"", after: "rerank: __zhompModelHubText(\"Rerank\")", count: 1 },
	{ before: "video: \"Video\"", after: "video: __zhompModelHubText(\"Video\")", count: 1 },
	{ before: "\"400k base · f400k fixed · 80% · empty resets\"", after: "__zhompModelHubText(\"400k base · f400k fixed · 80% · empty resets\")", count: 1 },
	{ before: "\"Roles\"", after: "__zhompModelHubText(\"Roles\")", count: 1 },
	{ before: "\"All models\"", after: "__zhompModelHubText(\"All models\")", count: 1 },
	{ before: "\"Add an API key for this provider in config.\"", after: "__zhompModelHubText(\"Add an API key for this provider in config.\")", count: 1 },
	{ before: "\"less than a minute ago\"", after: "__zhompModelHubText(\"less than a minute ago\")", count: 1 },
	{ before: "\"  No recently used models yet\"", after: "`  ${__zhompModelHubText(\"No recently used models yet\")}`", count: 1 },
	{ before: "`  No matching models in ${entry.label}. Switch to All models to search every provider.`", after: "`  ${__zhompModelHubText(\"No matching models in {provider}. Switch to All models to search every provider.\", { provider: entry.label })}`", count: 1 },
	{ before: "`  Using cached model list from ${age}. Live refresh is still pending.`", after: "`  ${__zhompModelHubText(\"Using cached model list from {age}. Live refresh is still pending.\", { age })}`", count: 1 },
	{ before: "`  Discovery endpoint ${http[2]} returned 404. Point baseUrl at the host that serves /models (usually .../v1).`", after: "`  ${__zhompModelHubText(\"Discovery endpoint {url} returned 404. Point baseUrl at the host that serves /models (usually .../v1).\", { url: http[2] ?? \"\" })}`", count: 1 },
	{ before: "`  Discovery failed: ${state.error}`", after: "`  ${__zhompModelHubText(\"Discovery failed: {error}\", { error: state.error })}`", count: 1 },
	{ before: "`  Provider unavailable. Using cached model list from ${age}.`", after: "`  ${__zhompModelHubText(\"Provider unavailable. Using cached model list from {age}.\", { age })}`", count: 1 },
	{ before: "\"  Using cached model list. Live refresh is still pending.\"", after: "`  ${__zhompModelHubText(\"Using cached model list. Live refresh is still pending.\")}`", count: 1 },
	{ before: "\"  Provider unavailable.\"", after: "`  ${__zhompModelHubText(\"Provider unavailable.\")}`", count: 1 },
	{ before: "\"  Provider requires authentication before models can be discovered.\"", after: "`  ${__zhompModelHubText(\"Provider requires authentication before models can be discovered.\")}`", count: 1 },
	{ before: "\"  Provider has not been refreshed yet.\"", after: "`  ${__zhompModelHubText(\"Provider has not been refreshed yet.\")}`", count: 1 },
	{ before: "\"  Discovery succeeded but returned 0 models. Check that /models returns { data: [{ id }] }.\"", after: "`  ${__zhompModelHubText(\"Discovery succeeded but returned 0 models. Check that /models returns { data: [{ id }] }.\")}`", count: 1 },
	{ before: "`Set ${envVars.join(\" or \")} in your environment, or add a key in config.`", after: "__zhompModelHubText(\"Set {envVars} in your environment, or add a key in config.\", { envVars: envVars.join(__zhompModelHubText(\" or \")) })", count: 1 },
	{ before: "`${entry.label} has no credentials configured. ${how}`", after: "`${__zhompModelHubText(\"{provider} has no credentials configured\", { provider: entry.label })}. ${how}`", count: 1 },
	{ before: "\" (off)\"", after: "__zhompModelHubText(\" (off)\")", count: 1 },
	{ before: "{ label: \"fallback\", action: \"fallback\" }", after: "{ label: __zhompModelHubText(\"fallback\"), action: \"fallback\" }", count: 1 },
	{ before: "chip.action === \"fallback\" ? \"retry-fallback\" : chip.label", after: "chip.action === \"fallback\" ? __zhompModelHubText(\"retry-fallback\") : chip.label", count: 1 },
	{ before: "{ label: \"project\", action: \"scope\", scope: \"project\" }", after: "{ label: __zhompModelHubText(\"project\"), action: \"scope\", scope: \"project\" }", count: 1 },
	{ before: "{ label: \"global\", action: \"scope\", scope: \"global\" }", after: "{ label: __zhompModelHubText(\"global\"), action: \"scope\", scope: \"global\" }", count: 1 },
	{ before: "label: scopedStorage ? `${scope} ${roleLabel}` : roleLabel", after: "label: scopedStorage ? `${__zhompModelHubText(scope)} ${roleLabel}` : roleLabel", count: 1 },
	{ before: "`fallbacks:${item.model.id}`", after: "__zhompModelHubText(\"fallbacks:{target}\", { target: item.model.id })", count: 1 },
	{ before: "`fallbacks:${item.model.provider}/*`", after: "__zhompModelHubText(\"fallbacks:{target}\", { target: `${item.model.provider}/*` })", count: 1 },
	{ before: "`for ${item.selector}`", after: "__zhompModelHubText(\"for {target}\", { target: item.selector })", count: 1 },
	{ before: "`for ${item.model.provider}/*`", after: "__zhompModelHubText(\"for {target}\", { target: `${item.model.provider}/*` })", count: 1 },
	{ before: "`${Math.round(ms / 60_000)}m ago`", after: "__zhompModelHubText(\"{count}m ago\", { count: String(Math.round(ms / 60_000)) })", count: 1 },
];

const JSX_NAME_VALIDATION_PATCHES: readonly ExactPatch[] = [
	{ before: "export const NAME_INPUT_HINT = \"letters, digits, - and _\";", after: "export const NAME_INPUT_HINT = __zhompModelHubText(\"letters, digits, - and _\");", count: 1 },
	{ before: "\"Enter a name\"", after: "__zhompModelHubText(\"Enter a name\")", count: 1 },
	{ before: "`Role \"${name}\" already exists`", after: "__zhompModelHubText(\"Role \\\"{name}\\\" already exists\", { name })", count: 1 },
	{ before: "\"No spaces: use - or _ between words\"", after: "__zhompModelHubText(\"No spaces: use - or _ between words\")", count: 1 },
	{ before: "\"Start with a letter\"", after: "__zhompModelHubText(\"Start with a letter\")", count: 1 },
	{ before: "`Use only ${NAME_INPUT_HINT}`", after: "__zhompModelHubText(\"Use only {hint}\", { hint: NAME_INPUT_HINT })", count: 1 },
];

const JSX_STYLE_PATCHES: readonly ExactPatch[] = [
	{ before: "\"Adding fallback for\"", after: "__zhompModelHubText(\"Adding fallback for\")", count: 1 },
	{ before: "\"Replacing fallback of\"", after: "__zhompModelHubText(\"Replacing fallback of\")", count: 1 },
	{ before: "\"Preset:\"", after: "__zhompModelHubText(\"Preset:\")", count: 1 },
	{ before: "\"custom\"", after: "__zhompModelHubText(\"custom\")", count: 1 },
	{ before: "\"Kind:\"", after: "__zhompModelHubText(\"Kind:\")", count: 1 },
	{ before: "\"Preset name:\"", after: "__zhompModelHubText(\"Preset name:\")", count: 1 },
	{ before: "\"New role name:\"", after: "__zhompModelHubText(\"New role name:\")", count: 1 },
	{ before: "\"Models\"", after: "__zhompModelHubText(\"Models\")", count: 1 },
	{ before: "\" Applying model…\"", after: "` ${__zhompModelHubText(\"Applying model…\")}`", count: 1 },
	{ before: "\" Assigning \"", after: "` ${__zhompModelHubText(\"Assigning\")} `", count: 1 },
	{ before: "\" Roles:\"", after: "` ${__zhompModelHubText(\"Roles:\")}`", count: 1 },
	{ before: "\"  Add an API key for this provider in config.\"", after: "`  ${__zhompModelHubText(\"Add an API key for this provider in config.\")}`", count: 1 },
	{ before: "ROLE_TABS.map(tab => (tab === \"kind\" ? \"kinds\" : tab))", after: "ROLE_TABS.map(tab => __zhompModelHubText(tab === \"kind\" ? \"Kinds\" : tab === \"chat\" ? \"Chat\" : \"All\"))", count: 1 },
	{ before: "\tMODEL_KIND_TABS,\n", after: "\tMODEL_KIND_LABELS,\n\tMODEL_KIND_TABS,\n", count: 1 },
	{ before: "segmentTrack(theme, MODEL_KIND_TABS, Math.max(0, MODEL_KIND_TABS.indexOf(hub.modelKindTab)))", after: "segmentTrack(theme, MODEL_KIND_TABS.map(tab => MODEL_KIND_LABELS[tab]), Math.max(0, MODEL_KIND_TABS.indexOf(hub.modelKindTab)))", count: 1 },
	{ before: "\"+ New role…\"", after: "`+ ${__zhompModelHubText(\"New role…\")}`", count: 1 },
	{ before: "\"+ New fallback…\"", after: "`+ ${__zhompModelHubText(\"New fallback…\")}`", count: 1 },
	{ before: "\"Model roles — f adds a retry fallback, cleared roles fall back to auto-selection\"", after: "__zhompModelHubText(\"Model roles — {key} adds a retry fallback, cleared roles fall back to auto-selection\", { key: \"f\" })", count: 1 },
	{ before: "` New fallback chain — ${enter} picks the model it protects, ${cancel} cancels`", after: "` ${__zhompModelHubText(\"New fallback chain\")} — ${enter} ${__zhompModelHubText(\"picks the model it protects\")}, ${cancel} ${__zhompModelHubText(\"cancels\")}`", count: 1 },
	{ before: "` — ${enter} picks the fallback model, ${cancel} cancels`", after: "` — ${enter} ${__zhompModelHubText(\"picks the fallback model\")}, ${cancel} ${__zhompModelHubText(\"cancels\")}`", count: 1 },
	{ before: "` — ${enter} assigns, ${cancel} cancels`", after: "` — ${enter} ${__zhompModelHubText(\"assigns\")}, ${cancel} ${__zhompModelHubText(\"cancels\")}`", count: 1 },
	{ before: "`Recently used models${scoped}`", after: "`${__zhompModelHubText(\"Recently used models\")}${scoped}`", count: 1 },
	{ before: "`${entry.label} · not configured`", after: "`${entry.label} · ${__zhompModelHubText(\"not configured\")}`", count: 1 },
	{ before: "`${entry.label} · refreshing model list…`", after: "`${entry.label} · ${__zhompModelHubText(\"refreshing model list…\")}`", count: 1 },
	{ before: "`auto → ${assignment.model.provider}/${assignment.model.id}`", after: "__zhompModelHubText(\"auto → {selector}\", { selector: `${assignment.model.provider}/${assignment.model.id}` })", count: 1 },
	{ before: "`All available models${scoped}`", after: "`${__zhompModelHubText(\"All available models\")}${scoped}`", count: 1 },
	{ before: "`${cycleKey} cycle:`", after: "`${cycleKey} ${__zhompModelHubText(\"cycle:\")}`", count: 1 },
	{ before: "`  ${theme.symbols.symbol(\"nav.cursor\")} Log in with OAuth (${keyLabel(theme, \"enter\")})`", after: "`  ${theme.symbols.symbol(\"nav.cursor\")} ${__zhompModelHubText(\"Log in with OAuth\")} (${keyLabel(theme, \"enter\")})`", count: 1 },
	{ before: "`${strip.model.id} limit:`", after: "`${strip.model.id} ${__zhompModelHubText(\"limit:\")}`", count: 1 },
	{ before: "\" · --models scope\"", after: "__zhompModelHubText(\" · --models scope\")", count: 1 },
	{ before: "`${entry.label} · ${entry.annotation ?? \"0\"} models${scoped}`", after: "`${entry.label} · ${__zhompModelHubText(\"{count} models\", { count: entry.annotation ?? \"0\" })}${scoped}`", count: 1 },
	{ before: "`↑ ${window.start} more`", after: "`↑ ${__zhompModelHubText(\"{count} more\", { count: String(window.start) })}`", count: 1 },
	{ before: "`↓ ${hub.rolesRows.length - window.end} more`", after: "`↓ ${__zhompModelHubText(\"{count} more\", { count: String(hub.rolesRows.length - window.end) })}`", count: 1 },
	{ before: "`  ${cycleKey} cycle is empty — press c on a role to add it`", after: "`  ${__zhompModelHubText(\"{cycle} cycle is empty — press {add} on a role to add it\", { cycle: cycleKey, add: \"c\" })}`", count: 1 },
	{ before: "`  ${entry.label} has no credentials configured`", after: "`  ${__zhompModelHubText(\"{provider} has no credentials configured\", { provider: entry.label })}`", count: 1 },
	{ before: "`  Set ${envVars.join(\" or \")} in your environment, or add a key in config.`", after: "`  ${__zhompModelHubText(\"Set {envVars} in your environment, or add a key in config.\", { envVars: envVars.join(__zhompModelHubText(\" or \")) })}`", count: 1 },
	{ before: "`  ${catalogCount} models in catalog:`", after: "`  ${__zhompModelHubText(\"{count} models in catalog:\", { count: String(catalogCount) })}`", count: 1 },
	{ before: "`${enter} save preset · ${cancel} cancel`", after: "`${enter} ${__zhompModelHubText(\"save preset\")} · ${cancel} ${__zhompModelHubText(\"cancel\")}`", count: 1 },
	{ before: "`${enter} create + pick model · ${cancel} cancel`", after: "`${enter} ${__zhompModelHubText(\"create + pick model\")} · ${cancel} ${__zhompModelHubText(\"cancel\")}`", count: 1 },
	{ before: "`${choose} choose · ${enter} assign/clear · ${cancel} cancel`", after: "`${choose} ${__zhompModelHubText(\"choose\")} · ${enter} ${__zhompModelHubText(\"assign/clear\")} · ${cancel} ${__zhompModelHubText(\"cancel\")}`", count: 1 },
	{ before: "`${choose} save scope · ${enter} choose · ${cancel} cancel`", after: "`${choose} ${__zhompModelHubText(\"save scope\")} · ${enter} ${__zhompModelHubText(\"choose\")} · ${cancel} ${__zhompModelHubText(\"cancel\")}`", count: 1 },
	{ before: "`${choose} thinking level · ${enter} apply · ${cancel} keep`", after: "`${choose} ${__zhompModelHubText(\"thinking level\")} · ${enter} ${__zhompModelHubText(\"apply\")} · ${cancel} ${__zhompModelHubText(\"keep\")}`", count: 1 },
	{ before: "`${enterRight} models · ${upDown} providers · type to search · ${kind} kind · ${cancel} cancel`", after: "`${enterRight} ${__zhompModelHubText(\"models\")} · ${upDown} ${__zhompModelHubText(\"providers\")} · ${__zhompModelHubText(\"type to search\")} · ${kind} ${__zhompModelHubText(\"kind\")} · ${cancel} ${__zhompModelHubText(\"cancel\")}`", count: 1 },
	{ before: "`${upDown} models · ${left} providers · type to search · ${kind} kind · ${cancel} cancel`", after: "`${upDown} ${__zhompModelHubText(\"models\")} · ${left} ${__zhompModelHubText(\"providers\")} · ${__zhompModelHubText(\"type to search\")} · ${kind} ${__zhompModelHubText(\"kind\")} · ${cancel} ${__zhompModelHubText(\"cancel\")}`", count: 1 },
	{ before: "`${upDown} providers · ${enterRight} roles · ${kind} tabs${presets ? ` · ${keyLabels(theme, [\"ctrl+left\", \"ctrl+right\"])} preset` : \"\"} · ${cancel} close`", after: "`${upDown} ${__zhompModelHubText(\"providers\")} · ${enterRight} ${__zhompModelHubText(\"roles\")} · ${kind} ${__zhompModelHubText(\"tabs\")}${presets ? ` · ${keyLabels(theme, [\"ctrl+left\", \"ctrl+right\"])} ${__zhompModelHubText(\"preset\")}` : \"\"} · ${cancel} ${__zhompModelHubText(\"close\")}`", count: 1 },
	{ before: "`${upDown} rows · ${enter} pick · type to search · ${left} providers · ${cancel} close`", after: "`${upDown} ${__zhompModelHubText(\"rows\")} · ${enter} ${__zhompModelHubText(\"pick\")} · ${__zhompModelHubText(\"type to search\")} · ${left} ${__zhompModelHubText(\"providers\")} · ${cancel} ${__zhompModelHubText(\"close\")}`", count: 1 },
	{ before: "`${upDown} rows · ${enter} replace · f add another · x remove${thinking}${compaction} · [/] reorder · ${left} providers`", after: "`${upDown} ${__zhompModelHubText(\"rows\")} · ${enter} ${__zhompModelHubText(\"replace\")} · f ${__zhompModelHubText(\"add another\")} · x ${__zhompModelHubText(\"remove\")}${thinking}${compaction} · [/] ${__zhompModelHubText(\"reorder\")} · ${left} ${__zhompModelHubText(\"providers\")}`", count: 1 },
	{ before: "`${upDown} rows · ${keyLabels(theme, [\"enter\", \"f\"])} add fallback · x clear chain · ${left} providers`", after: "`${upDown} ${__zhompModelHubText(\"rows\")} · ${keyLabels(theme, [\"enter\", \"f\"])} ${__zhompModelHubText(\"add fallback\")} · x ${__zhompModelHubText(\"clear chain\")} · ${left} ${__zhompModelHubText(\"providers\")}`", count: 1 },
	{ before: "`${upDown} rows · ${enter} new model/provider fallback chain · ${left} providers`", after: "`${upDown} ${__zhompModelHubText(\"rows\")} · ${enter} ${__zhompModelHubText(\"new model/provider fallback chain\")} · ${left} ${__zhompModelHubText(\"providers\")}`", count: 1 },
	{ before: "` · ${keyLabels(theme, [\"p\", \"shift+p\"])} preset`", after: "` · ${keyLabels(theme, [\"p\", \"shift+p\"])} ${__zhompModelHubText(\"preset\")}`", count: 1 },
	{ before: "`${upDown} rows · ${enter} pick · f fallback · x clear${thinking}${compaction} · c cycle · [/] reorder · n new${save}${switchPreset}`", after: "`${upDown} ${__zhompModelHubText(\"rows\")} · ${enter} ${__zhompModelHubText(\"pick\")} · f ${__zhompModelHubText(\"fallback\")} · x ${__zhompModelHubText(\"clear\")}${thinking}${compaction} · c ${__zhompModelHubText(\"cycle\")} · [/] ${__zhompModelHubText(\"reorder\")} · n ${__zhompModelHubText(\"new\")}${save}${switchPreset}`", count: 1 },
	{ before: "`${enter} log in · ${upDown} providers · ${cancel} close`", after: "`${enter} ${__zhompModelHubText(\"log in\")} · ${upDown} ${__zhompModelHubText(\"providers\")} · ${cancel} ${__zhompModelHubText(\"close\")}`", count: 1 },
	{ before: "`${upDown} providers · ${cancel} close`", after: "`${upDown} ${__zhompModelHubText(\"providers\")} · ${cancel} ${__zhompModelHubText(\"close\")}`", count: 1 },
	{ before: "` · ${keyLabel(theme, \"f5\")} refresh`", after: "` · ${keyLabel(theme, \"f5\")} ${__zhompModelHubText(\"refresh\")}`", count: 1 },
	{ before: "`${enterRight} models · ${upDown} providers · type to search · ${kind} kind${refresh} · ${cancel} close`", after: "`${enterRight} ${__zhompModelHubText(\"models\")} · ${upDown} ${__zhompModelHubText(\"providers\")} · ${__zhompModelHubText(\"type to search\")} · ${kind} ${__zhompModelHubText(\"kind\")}${refresh} · ${cancel} ${__zhompModelHubText(\"close\")}`", count: 1 },
	{ before: "`${enter} assign roles · ${upDown} models · ${left} providers · type to search · ${kind} kind${refresh} · ${cancel} close`", after: "`${enter} ${__zhompModelHubText(\"assign roles\")} · ${upDown} ${__zhompModelHubText(\"models\")} · ${left} ${__zhompModelHubText(\"providers\")} · ${__zhompModelHubText(\"type to search\")} · ${kind} ${__zhompModelHubText(\"kind\")}${refresh} · ${cancel} ${__zhompModelHubText(\"close\")}`", count: 1 },
	{ before: "\"pick fallback\"", after: "__zhompModelHubText(\"pick fallback\")", count: 1 },
	{ before: "\"pick the protected model\"", after: "__zhompModelHubText(\"pick the protected model\")", count: 1 },
	{ before: "\"assign\"", after: "__zhompModelHubText(\"assign\")", count: 1 },
	{ before: "\" · k compaction limit\"", after: "` · k ${__zhompModelHubText(\"compaction limit\")}`", count: 1 },
	{ before: "\" · t thinking\"", after: "` · t ${__zhompModelHubText(\"thinking\")}`", count: 2 },
	{ before: "\" · s save preset\"", after: "` · s ${__zhompModelHubText(\"save preset\")}`", count: 1 },
	{ before: "`${enter} ${compactionConfirmPending(strip) ? \"accept\" : \"set\"} compaction point · ${cancel} cancel`", after: "`${enter} ${compactionConfirmPending(strip) ? __zhompModelHubText(\"accept compaction point\") : __zhompModelHubText(\"set compaction point\")} · ${cancel} ${__zhompModelHubText(\"cancel\")}`", count: 1 },
];

const JSX_STYLE_NAME_PATCHES: readonly ExactPatch[] = [
	{
		before: 'return strip.error ? { text: strip.error, style: "error" } : { text: NAME_INPUT_HINT, style: "dim" };',
		after: 'return strip.error ? { text: strip.error, style: "error" } : { text: NAME_INPUT_HINT, style: "dim" };',
		count: 1,
	},
];

const JSX_STYLE_LEGACY_NAME_PATCHES: readonly ExactPatch[] = [
	{ before: "\"(letters, digits, - and _)\"", after: "__zhompModelHubText(\"(letters, digits, - and _)\")", count: 1 },
];
function patchesFor(shape: ModelHubShape, source: string): readonly ExactPatch[] {
	if (shape === "jsx") {
		const iconActions = source.includes('const icon = hub.iconProviderId() ? pickerAction("icon", "Set icon", "f7") : undefined;');
		return [...JSX_PATCHES, ...(iconActions ? JSX_ICON_ACTION_PATCHES : JSX_ACTION_PATCHES)];
	}
	if (shape === "jsx-state") {
		const nameValidation = source.includes("NAME_INPUT_HINT") || source.includes("function nameError(");
		return [...JSX_STATE_PATCHES, ...(nameValidation ? JSX_NAME_VALIDATION_PATCHES : [])];
	}
	if (shape === "jsx-style") {
		const nameNotice = source.includes('export function nameNotice(');
		return [...JSX_STYLE_PATCHES, ...(nameNotice ? JSX_STYLE_NAME_PATCHES : JSX_STYLE_LEGACY_NAME_PATCHES)];
	}
	const common = commonPatches(shape);
	const oauthPatches = shape === "legacy" && countOccurrences(source, LEGACY_1832_OAUTH_MARKER) === 1
		? LEGACY_1832_OAUTH_PATCHES
		: PROVIDER_ANSI_OAUTH_PATCHES;
	if (shape !== "legacy") {
		const hasPresets = shape === "described-presets" || shape === "described-compaction-presets";
		const hasCompaction = shape === "described-compaction-presets";
		const footerVariant = hasCompaction ? DESCRIBED_COMPACTION_FOOTER_PATCHES : DESCRIBED_PRE_COMPACTION_FOOTER_PATCHES;
		let presetFooterPatches: readonly ExactPatch[];
		switch (shape) {
			case "described-presets":
				presetFooterPatches = DESCRIBED_PRESET_FOOTER_PATCHES;
				break;
			case "described-compaction-presets":
				presetFooterPatches = DESCRIBED_COMPACTION_PRESET_FOOTER_PATCHES;
				break;
			default:
				presetFooterPatches = DESCRIBED_BASE_FOOTER_PATCHES;
		}
		const uiVariant = hasCompaction ? DESCRIBED_COMPACTION_ONLY_PATCHES : DESCRIBED_PRE_COMPACTION_ONLY_PATCHES;
		return [
			...common,
			...PROVIDER_DISCOVERY_PATCHES,
			...PROVIDER_ANSI_STATUS_PATCHES,
			...PROVIDER_ANSI_LOCKED_PATCHES,
			...oauthPatches,
			...DESCRIBED_STATUS_PATCHES,
			...DESCRIBED_FOOTER_PATCHES,
			...footerVariant,
			...presetFooterPatches,
			...DESCRIBED_ONLY_PATCHES,
			...uiVariant,
			...(hasPresets ? DESCRIBED_PRESET_UI_PATCHES : []),
		];
	}
	return [
		...common,
		...PROVIDER_DISCOVERY_PATCHES,
		...PROVIDER_ANSI_STATUS_PATCHES,
		...PROVIDER_ANSI_LOCKED_PATCHES,
		...oauthPatches,
		...LEGACY_STATUS_PATCHES,
		...LEGACY_FOOTER_PATCHES,
	];
}


export function translateModelHubSource(
	source: string,
	dictionary: Dictionary,
): { source: string; translated: number; supported: boolean } {
	try {
		const shape = isSupportedShape(source);
		if (!shape) return { source, translated: 0, supported: false };
		const translatedSource = applyPatches(source, patchesFor(shape, source));
		if (translatedSource === undefined) return { source, translated: 0, supported: false };
		const translations = getTextTranslations(dictionary);
		const translated = Object.keys(translations).length;
		if (translated === 0) return { source, translated: 0, supported: true };
		// Keep the JSX runtime pragma before executable code.
		const pragmaEnd = source.startsWith("/** @jsxImportSource ") ? source.indexOf("\n") + 1 : 0;
		return {
			source: `${translatedSource.slice(0, pragmaEnd)}${modelHubHelpers(translations)}\n\n${translatedSource.slice(pragmaEnd)}`,
			translated,
			supported: true,
		};
	} catch {
		return { source, translated: 0, supported: false };
	}
}

const translationsByPath = new Map<string, Dictionary>();

function modulePathKey(path: string): string {
	const absolute = resolve(path);
	return process.platform === "win32" ? absolute.toLowerCase() : absolute;
}


export function registerModelTranslation(modelHubPath: string, dictionary: Dictionary): void {
	try {
		if (!isAbsolute(modelHubPath)) {
			reportDiagnostic("model hub translation skipped: expected an absolute module path");
			return;
		}
		const targets = [resolve(modelHubPath)];
		const modelHubSource = readFileSync(modelHubPath, "utf8");
		if (isSupportedShape(modelHubSource) === "jsx") {
			if (!translateModelHubSource(modelHubSource, dictionary).supported) {
				reportDiagnostic(`model hub source shape unsupported; skipped ${modelHubPath}`);
				return;
			}
			const siblings: readonly [string, ModelHubShape][] = [
				[resolve(dirname(modelHubPath), "model-hub-state.ts"), "jsx-state"],
				[resolve(dirname(modelHubPath), "../../styles/pickers/model-hub.ts"), "jsx-style"],
			];
			// The three modules form one UI. Refuse a partial hook when a sibling drifts.
			for (const [path, shape] of siblings) {
				const source = readFileSync(path, "utf8");
				if (isSupportedShape(source) !== shape || !translateModelHubSource(source, dictionary).supported) {
					reportDiagnostic(`model hub sibling source shape unsupported; skipped ${path}`);
					return;
				}
				targets.push(path);
			}
		}
		const alreadyRegistered = translationsByPath.has(modulePathKey(modelHubPath));
		for (const path of targets) translationsByPath.set(modulePathKey(path), dictionary);
		if (alreadyRegistered) return;
		const filter = new RegExp(`^(?:${targets.map(path => path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`, process.platform === "win32" ? "i" : "");
		Bun.plugin({
			name: "zhomp-model-hub-translation",
			setup(build) {
				build.onLoad({ filter }, ({ path }) => {
					const source = readFileSync(path, "utf8");
					const result = translateModelHubSource(source, translationsByPath.get(modulePathKey(path)) ?? {});
					if (!result.supported) reportDiagnostic(`model hub source shape unsupported; skipped ${path}`);
					return { contents: result.source, loader: extname(path) === ".tsx" ? "tsx" : "ts", resolveDir: dirname(path) };
				});
			},
		});
	} catch (error) {
		reportDiagnostic(`model hub translation registration failed: ${error instanceof Error ? error.message : String(error)}`);
	}
}
