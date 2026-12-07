import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { LaunchConfig } from "../runtime/host";
import { parseDictionaryText } from "./dictionary-validation";
import { createCurrentUiFixture } from "./current-ui-fixtures";
import { assertCurrentCoreSurface } from "./current-core-surface";
import { assertCurrentDialogSurface } from "./current-dialog-surface";
import { assertCurrentManagementSurface } from "./current-management-surface";

const mode = process.env.MENU_SURFACE_MODE;
if (mode !== "ordinary" && mode !== "translated" && mode !== "hostile") {
	throw new Error("MENU_SURFACE_MODE must be ordinary, translated, or hostile");
}
const configPath = process.env.OMP_ZH_CONFIG;
const probeRoot = process.env.PROBE_DIR;
if (!configPath || !probeRoot) throw new Error("Current menu probe requires an installed launch config and isolated probe directory");
const installedRoot = dirname(configPath);
const hostModule = await import(pathToFileURL(join(installedRoot, "host.ts")).href) as { readLaunchConfig(path: string): LaunchConfig };
const launch = hostModule.readLaunchConfig(configPath);
const dictionary = parseDictionaryText(readFileSync(launch.dictPath, "utf8"));
// These modules come from launch.json: static imports could load a different installed host.
const translations = mode === "hostile" ? {
	...dictionary,
	"Queue mode": '队列"; globalThis.__zhompMenuInjected = true; // $&',
	"Resume Session ({scope})": '恢复会话（{scope}）"; globalThis.__zhompMenuInjected = true; // $&',
	"Paste inline": "相同显示名称",
	"Insert as editable text": "相同显示名称",
} : dictionary;
const dictionaryPath = mode === "hostile" ? join(probeRoot, "current-menu-hostile.json") : launch.dictPath;
if (mode === "hostile") writeFileSync(dictionaryPath, JSON.stringify(translations), "utf8");
process.env.OMP_ZH_DICT = dictionaryPath;
process.env.OMP_ZH_ENABLED = "1";
process.env.OMP_ZH_PROCESS_ID = mode === "ordinary" ? "-1" : String(process.pid);
(globalThis as typeof globalThis & { __zhompMenuInjected?: boolean }).__zhompMenuInjected = false;
const extension = await import(pathToFileURL(launch.extensionPath).href) as {
	preparePreloadDisplayTranslations(config: LaunchConfig, path: string): Promise<void>;
};
await extension.preparePreloadDisplayTranslations(launch, configPath);
const settings = await import(pathToFileURL(join(launch.host.packageDir, "src/config/settings.ts")).href) as {
	Settings: { init(options: { cwd: string; agentDir: string; inMemory: true; readOnly: true }): Promise<unknown> };
	resetSettingsForTest(): void;
};
await settings.Settings.init({ cwd: probeRoot, agentDir: probeRoot, inMemory: true, readOnly: true });
try {
	if (mode !== "ordinary") {
		const loaderPath = Bun.resolveSync("@oh-my-pi/pi-coding-agent/extensibility/extensions/loader", launch.host.packageDir);
		const loader = await import(pathToFileURL(loaderPath).href) as {
			loadExtensions(paths: string[], cwd: string): Promise<{ errors: readonly unknown[] }>;
		};
		const loaded = await loader.loadExtensions([launch.extensionPath], probeRoot);
		deepStrictEqual(loaded.errors, [], "the installed extension must translate replacement settings metadata");
	}
	const fixture = await createCurrentUiFixture(launch.host);
	const translated = mode !== "ordinary";
	const families: string[] = [];
	const failures: Error[] = [];
	const groups = [
		["core", () => assertCurrentCoreSurface(fixture, translated, translations, mode === "hostile")],
		["dialog", () => assertCurrentDialogSurface(fixture, translated, translations)],
		["management", () => assertCurrentManagementSurface(fixture, translated, translations)],
	] as const;
	for (const [name, verify] of groups) {
		try { families.push(...await verify()); }
		catch (cause) { failures.push(new Error(`${name} menu surface failed`, { cause })); }
	}
	if (failures.length > 0) throw new AggregateError(failures, "Current menu surface failures");
	strictEqual((globalThis as typeof globalThis & { __zhompMenuInjected?: boolean }).__zhompMenuInjected, false);
	console.log(JSON.stringify({ component: "CurrentMenus", hostVersion: launch.host.version, mode, families }));
} finally {
	settings.resetSettingsForTest();
}
