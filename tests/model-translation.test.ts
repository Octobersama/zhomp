import { deepStrictEqual, strictEqual } from "node:assert";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "bun:test";
import { discoverPackage } from "../scripts/install-core";
import { readSupportPolicy } from "../runtime/host";
import {
	registerModelTranslation,
	translateModelHubSource,
} from "../runtime/model-ui";
import { findMissingModelHubTranslations, MODEL_HUB_TEXT_KEYS } from "../runtime/model-text";
import { parseDictionaryText } from "../extensions/zhomp";
import type { Dictionary } from "../extensions/zhomp";
import { makeTempDir, removeTree, runCommand, writeText } from "./verification-fixtures";

const repoDir = dirname(dirname(fileURLToPath(import.meta.url)));
const host = discoverPackage(readSupportPolicy(repoDir).range);
const modelHubSource = readFileSync(host.modelHubPath, "utf8");
const modelHubModules = host.modelHubPath.endsWith(".tsx")
	? [
		{ path: host.modelHubPath, source: modelHubSource, loader: "tsx" as const },
		...["model-hub-state.ts", "../../styles/pickers/model-hub.ts"].map(relativePath => {
			const path = join(dirname(host.modelHubPath), relativePath);
			return { path, source: readFileSync(path, "utf8"), loader: "ts" as const };
		}),
	]
	: [{ path: host.modelHubPath, source: modelHubSource, loader: "ts" as const }];
const dictionary: Dictionary = parseDictionaryText(readFileSync(join(repoDir, "dict", "zh-CN.json"), "utf8")) ?? {};

describe("ModelHub translation fail-closed behavior", () => {
	test("leaves omitted dictionary entries unchanged in the supported source", () => {
		for (const { path, source } of modelHubModules) {
			const translated = translateModelHubSource(source, {});
			strictEqual(translated.supported, true, path);
			strictEqual(translated.translated, 0, path);
			strictEqual(translated.source, source, path);
		}
	});
	test("validates the shipped ModelHub dictionary against the shared catalogue", () => {
		deepStrictEqual(findMissingModelHubTranslations(dictionary), [], "every live ModelHub label needs a Chinese translation");

		const withoutRequiredLabel = { ...dictionary };
		const requiredKey = MODEL_HUB_TEXT_KEYS[0];
		delete withoutRequiredLabel[requiredKey];
		deepStrictEqual(findMissingModelHubTranslations(withoutRequiredLabel), [requiredKey]);

		const whitespaceErrors: string[] = [];
		for (const key of MODEL_HUB_TEXT_KEYS) {
			const translation = dictionary[key];
			if (typeof translation !== "string") continue;
			if (key.startsWith(" ") !== translation.startsWith(" ") || key.endsWith(" ") !== translation.endsWith(" ")) {
				whitespaceErrors.push(key);
			}
			const keyPlaceholders = key.match(/\{[^{}]+\}/g) ?? [];
			const translationPlaceholders = translation.match(/\{[^{}]+\}/g) ?? [];
			deepStrictEqual(translationPlaceholders.sort(), keyPlaceholders.sort(), `translation placeholders must match ${key}`);
		}
		deepStrictEqual(whitespaceErrors, [], "catalogue translations must preserve leading and trailing spaces");
	});

	test("translates every current module into valid TypeScript or JSX", () => {
		for (const { path, source, loader } of modelHubModules) {
			const translated = translateModelHubSource(source, dictionary);
			strictEqual(translated.supported, true, path);
			strictEqual(translated.translated > 0, true, path);
			new Bun.Transpiler({ loader, target: "bun" }).transformSync(translated.source);
			if (loader === "tsx") {
				strictEqual(translated.source.startsWith("/** @jsxImportSource @oh-my-pi/pi-tui */"), true);
				strictEqual(translated.source.includes('import { modelPreview } from "./model-browser";'), true,
					"the shared ModelBrowser preview must keep its original import");
			}
		}
	});

	test("rejects drift in any current JSX module without a partial rewrite", () => {
		if (!host.modelHubPath.endsWith(".tsx")) return;
		const changes = [
			[['placeholder: "Search models…"', 'placeholder: "Search differently…"'], ['"Set icon"', '"Choose icon"']],
			[['"  No recently used models yet"', '"  A different empty message"'], ['"letters, digits, - and _"', '"a changed naming rule"']],
			[['"+ New role…"', '"+ Create role…"'], ['text: NAME_INPUT_HINT, style: "dim"', 'text: NAME_INPUT_HINT, style: "warning"']],
		] as const;
		for (const [index, { source, path }] of modelHubModules.entries()) {
			for (const [variant, [before, after]] of changes[index]!.entries()) {
				if (variant === 0) strictEqual(source.includes(before), true, path);
				else if (!source.includes(before)) continue;
				const changed = source.replace(before, after);
				deepStrictEqual(translateModelHubSource(changed, dictionary), {
					source: changed, translated: 0, supported: false,
				}, path);
			}
		}
	});

	test("quotes hostile dictionary strings safely in every current module", () => {
		const hostile = Object.fromEntries(MODEL_HUB_TEXT_KEYS.map(key => [key,
			`'\";globalThis.__modelInjected=true;// $& $\` $' \\ ${key}`,
		]));
		for (const { source, loader, path } of modelHubModules) {
			const translated = translateModelHubSource(source, hostile);
			strictEqual(translated.supported, true, path);
			new Bun.Transpiler({ loader, target: "bun" }).transformSync(translated.source);
		}
	});

	test("skips an unknown module shape without changing its source", () => {
		const unknown = "export const unrelated = 'Models';\n";
		const translated = translateModelHubSource(unknown, dictionary);
		strictEqual(translated.supported, false);
		strictEqual(translated.translated, 0);
		strictEqual(translated.source, unknown);
	});

	test("keeps an unrecognized model module usable without intercepting sibling modules", async () => {
		const root = makeTempDir("zhomp-model-shape");
		try {
			const target = join(root, "model-hub.ts");
			const sibling = join(root, "sibling", "model-hub.ts");
			const program = join(root, "probe.ts");
			writeText(target, 'export class ModelHubComponent { render() { return ["Models", "Roles"]; } }');
			writeText(sibling, 'export const label = "Models";');
			writeText(program, `import { registerModelTranslation } from ${JSON.stringify(join(repoDir, "runtime", "model-ui.ts"))};
registerModelTranslation(${JSON.stringify(target)}, { Models: "模型", Roles: "角色" });
const target = await import(${JSON.stringify(target)});
const sibling = await import(${JSON.stringify(sibling)});
console.log(JSON.stringify({ panel: new target.ModelHubComponent().render(), sibling: sibling.label }));
`);
			const result = await runCommand(process.execPath, ["--no-install", "--no-env-file", program], { timeout: 30_000 });
			strictEqual(result.exitCode, 0, result.stderr || result.stdout);
			deepStrictEqual(JSON.parse(result.stdout.trim().split("\n").at(-1) ?? ""), { panel: ["Models", "Roles"], sibling: "Models" });
		} finally { removeTree(root); }
	}, 35_000);
});
