import { deepStrictEqual, notStrictEqual, strictEqual, throws } from "node:assert";
import { describe, test } from "bun:test";
import {
	isTranslationEnabled,
	parseDictionary,
	parseDictionaryText,
	translateSettings,
	type TranslationHost,
} from "../extensions/zhomp";

type FixtureSetting = {
	id: string;
	value: string;
	default: string;
	enumValues: readonly string[];
	validate: (value: unknown) => boolean;
	ui: {
		tab: string;
		group: string;
		label: string;
		description: string;
		warning?: string;
		options: Array<{ value: string; label: string; description: string }>;
	};
};

function createFixture(): {
	host: TranslationHost;
	setting: FixtureSetting;
	groupList: string[];
	optionList: FixtureSetting["ui"]["options"];
	validate: FixtureSetting["validate"];
} {
	const groupList = ["General"];
	const validate = (value: unknown): boolean => typeof value === "string";
	const optionList = [
		{ value: "dark", label: "Dark", description: "Dark theme" },
		{ value: "light", label: "Light", description: "Light theme" },
	];
	const setting: FixtureSetting = {
		id: "appearance.theme",
		value: "dark",
		default: "dark",
		enumValues: ["dark", "light"],
		validate,
		ui: {
			tab: "appearance",
			group: groupList[0],
			label: "Theme",
			description: "Choose a theme",
			warning: "Preview changes",
			options: optionList,
		},
	};
	const host: TranslationHost = {
		orderedSettings: () => [setting],
		tabMetadata: {
			appearance: { label: "Appearance", icon: "tab.appearance" },
		},
		tabGroups: { appearance: groupList },
	};
	return { host, setting, groupList, optionList, validate };
}

describe("translation boundary", () => {
	test("translates only display fields in place and preserves identities", () => {
		const { host, setting, groupList, optionList, validate } = createFixture();
		const tab = host.tabMetadata as { appearance: { label: string; icon: string } };
		const tabObject = tab.appearance;
		const uiObject = setting.ui;
		const enumValues = setting.enumValues;
		const value = setting.value;
		const defaultValue = setting.default;
		const settingId = setting.id;
		const validator = setting.validate;
		const groups = host.tabGroups as { appearance: string[] };
		const groupArray = groups.appearance;
		const optionObject = optionList[0];
		const secondOptionObject = optionList[1];
		const optionValues = optionList.map(option => option.value);

		translateSettings(host, {
			Appearance: "外观",
			General: "通用",
			Theme: "主题",
			"Choose a theme": "选择主题",
			"Preview changes": "预览更改",
			Dark: "深色",
			"Dark theme": "深色主题",
			Light: "浅色",
			"Light theme": "浅色主题",
		});

		strictEqual(tab.appearance, tabObject);
		strictEqual(setting.ui, uiObject);
		strictEqual(setting.enumValues, enumValues);
		strictEqual(setting.value, value);
		strictEqual(setting.default, defaultValue);
		strictEqual(setting.id, settingId);
		strictEqual(setting.validate, validator);
		strictEqual(groupArray, groupList);
		strictEqual(optionList, setting.ui.options);
		strictEqual(optionList[0], optionObject);
		strictEqual(optionList[1], secondOptionObject);
		strictEqual(optionList[0].value, optionValues[0]);
		strictEqual(optionList[1].value, optionValues[1]);
		strictEqual(tab.appearance.label, "外观");
		strictEqual(groupList[0], "通用");
		strictEqual(setting.ui.group, "通用");
		strictEqual(setting.ui.label, "主题");
		strictEqual(setting.ui.description, "选择主题");
		strictEqual(setting.ui.warning, "预览更改");
		strictEqual(optionList[0].label, "深色");
		strictEqual(optionList[0].description, "深色主题");
		strictEqual(validate("still same function"), true);
	});

	test("preserves raw option values as labels while translating descriptions", () => {
		const { host, optionList } = createFixture();
		optionList[0].value = "high";
		optionList[0].label = "high";
		optionList[0].description = "High reasoning effort";
		const selectedValue = optionList[0].value;

		translateSettings(host, {
			high: "恶意改写",
			"High reasoning effort": "高推理强度",
			Light: "浅色",
			"Light theme": "浅色主题",
		});

		strictEqual(optionList[0].value, selectedValue);
		strictEqual(optionList[0].label, "high");
		strictEqual(optionList[0].description, "高推理强度");
		strictEqual(optionList[1].value, "light");
		strictEqual(optionList[1].label, "浅色");
	});

	test("translates optional native page leads in place without changing tab IDs", () => {
		const { host, setting } = createFixture();
		const tabLeads = { appearance: "Appearance lead" };
		const hostWithLeads = { ...host, tabLeads };
		const tabMetadata = host.tabMetadata;

		translateSettings(hostWithLeads, {
			appearance: "页签编号",
			"Appearance lead": "外观简介",
		});

		strictEqual(tabLeads.appearance, "外观简介");
		strictEqual(hostWithLeads.tabLeads, tabLeads);
		strictEqual(hostWithLeads.tabMetadata, tabMetadata);
		strictEqual(setting.ui.tab, "appearance");
		strictEqual(setting.id, "appearance.theme");
		deepStrictEqual(Object.keys(tabLeads), ["appearance"]);
	});

	test("accepts older host metadata without optional tab leads", () => {
		const { host, setting } = createFixture();

		translateSettings(host, { Theme: "主题" });

		strictEqual(setting.ui.label, "主题");
	});

	test("rejects malformed optional tab leads before mutating settings metadata", () => {
		const { host, setting, groupList } = createFixture();
		const tabLeads = { appearance: 7 };
		const hostWithInvalidLeads = { ...host, tabLeads };

		throws(() => translateSettings(hostWithInvalidLeads, {
			Appearance: "外观",
			General: "通用",
			"Appearance lead": "外观简介",
		}));

		strictEqual(setting.ui.label, "Theme");
		strictEqual(groupList[0], "General");
		strictEqual(tabLeads.appearance, 7);
	});

	test("keeps a shared group name consistent and is idempotent", () => {
		const { host, setting, groupList } = createFixture();
		const dictionary = { General: "通用", Theme: "主题", "Choose a theme": "选择主题" };
		translateSettings(host, dictionary);
		const translatedGroups = host.tabGroups as { appearance: string[] };
		strictEqual(translatedGroups.appearance, groupList);
		strictEqual(translatedGroups.appearance[0], "通用");
		strictEqual(setting.ui.group, "通用");
		translateSettings(host, dictionary);
		strictEqual(setting.ui.label, "主题");
	});

	test("rejects unknown dictionary roots and ignores non-string entries", () => {
		strictEqual(parseDictionary(null), undefined);
		strictEqual(parseDictionary([]), undefined);
		strictEqual(parseDictionary("text"), undefined);
		strictEqual(parseDictionaryText("{ malformed"), undefined);
		deepStrictEqual(parseDictionary({ Keep: "保留", Empty: "", Null: null, Number: 1 }), { Keep: "保留" });
	});

	test("does not enable translation for an unset, empty, or different process id", () => {
		strictEqual(isTranslationEnabled({}), false);
		strictEqual(isTranslationEnabled({ OMP_ZH_ENABLED: "", OMP_ZH_PROCESS_ID: String(process.pid) }), false);
		strictEqual(isTranslationEnabled({ OMP_ZH_ENABLED: "0", OMP_ZH_PROCESS_ID: String(process.pid) }), false);
		strictEqual(isTranslationEnabled({ OMP_ZH_ENABLED: "1", OMP_ZH_PROCESS_ID: "other-process" }), false);
		strictEqual(isTranslationEnabled({ OMP_ZH_ENABLED: "1", OMP_ZH_PROCESS_ID: String(process.pid) }), true);
	});

	test("translates current settings metadata without inventing removed tab metadata", () => {
		const { host, setting, groupList, optionList, validate } = createFixture();
		const settingTabs = ["appearance"];
		const currentHost: TranslationHost = {
			orderedSettings: host.orderedSettings,
			settingTabs,
			tabGroups: host.tabGroups,
		};
		translateSettings(currentHost, {
			General: "通用",
			Theme: "主题",
			"Choose a theme": "选择主题",
			Dark: "深色",
			"Dark theme": "深色主题",
		});
		strictEqual(currentHost.tabMetadata, undefined);
		strictEqual(currentHost.settingTabs, settingTabs);
		deepStrictEqual(settingTabs, ["appearance"]);
		strictEqual(setting.ui.label, "主题");
		strictEqual(setting.ui.group, "通用");
		strictEqual(groupList[0], "通用");
		strictEqual(setting.ui.options, optionList);
		strictEqual(optionList[0]?.value, "dark");
		strictEqual(optionList[0]?.label, "深色");
		strictEqual(setting.validate, validate);
	});

	test("rejects mismatched current tab IDs before mutating any metadata", () => {
		for (const settingTabs of [undefined, [], ["appearance", "appearance"], ["model"]]) {
			const { host, setting, groupList } = createFixture();
			throws(() => translateSettings({
				orderedSettings: host.orderedSettings,
				settingTabs,
				tabGroups: host.tabGroups,
			}, { Theme: "主题", General: "通用" }));
			strictEqual(setting.ui.label, "Theme");
			strictEqual(groupList[0], "General");
		}
	});

	test("keeps rendered shortcut templates live and exact", () => {
		const cases = [
			{
				source: "Where the session draws in a plain terminal (Tern draws its own): inline keeps the transcript in terminal scrollback; fullscreen uses the alternate screen with the composer pinned to the bottom and the transcript scrolled in omp (PgUp/PgDn, Ctrl+Home/Ctrl+End, mouse wheel), written to the terminal on exit unless Fullscreen Exit Transcript is off. Drag to select text; double-click selects a word, triple-click a line. {shift}+drag (Option+drag in iTerm2) bypasses omp selection",
				key: "shift",
				shortcuts: ["Shift", "⇧", "\x1b[33m⇧\x1b[0m"],
			},
			{
				source: "Capture mouse clicks in the main session so live subagent cards and HUD rows focus on click, with a hover highlight on the target, and clicks on extension-owned links reach their extension (the link-hint key picks them without the mouse). Native text selection becomes {shift}+drag while on, and in inline mode mouse capture stops native wheel scrolling — the terminal reports wheel ticks to omp instead — so scroll with the terminal's keyboard scrollback keys, or turn this off",
				key: "shift",
				shortcuts: ["Shift", "⇧", "\x1b[33m⇧\x1b[0m"],
			},
			{
				source: "What {ctrlD} on an empty editor does before quitting: nothing (quit at once), require a second press within a moment, or ask for confirmation",
				key: "ctrlD",
				shortcuts: ["Ctrl+D", "⌃D", "\x1b[33m⌃D\x1b[0m"],
			},
			{
				source: "What {ctrlC} on a non-empty prompt does before clearing it: nothing (clear at once), require a second press within a moment, or ask for confirmation",
				key: "ctrlC",
				shortcuts: ["Ctrl+C", "⌃C", "\x1b[33m⌃C\x1b[0m"],
			},
			{
				source: "{escape} on a running main-agent turn asks before stopping it; the stop control still stops at once",
				key: "escape",
				shortcuts: ["Esc", "⎋", "\x1b[33m⎋\x1b[0m"],
			},
		];
		for (const { source, key, shortcuts } of cases) {
			const { host, setting } = createFixture();
			const placeholder = `{${key}}`;
			let shortcut = shortcuts[0]!;
			let suffix = "";
			Object.defineProperty(setting.ui, "description", {
				configurable: true,
				get() { return source.replace(placeholder, shortcut) + suffix; },
			});
			translateSettings(host, { [source]: `保留快捷键 ${placeholder}` });
			for (const rendered of shortcuts) {
				shortcut = rendered;
				strictEqual(setting.ui.description, `保留快捷键 ${rendered}`);
			}
			suffix = " custom";
			strictEqual(setting.ui.description, source.replace(placeholder, shortcut) + suffix);
			suffix = "";
			translateSettings(host, { [source]: "缺少快捷键占位符" });
			strictEqual(setting.ui.description, source.replace(placeholder, shortcut));
		}
	});

	test("validates the complete host before making a partial mutation", () => {
		const { host } = createFixture();
		const tab = host.tabMetadata as { appearance: { label: string; icon: string } };
		const groups = host.tabGroups as { appearance: string[] };
		const beforeTab = tab.appearance.label;
		const beforeGroup = groups.appearance[0];
		tab.appearance.icon = "tab.appearance";
		const invalidHost: TranslationHost = {
			...host,
			tabGroups: { appearance: ["General", 4] },
		};
		let error: unknown;
		try {
			translateSettings(invalidHost, { Appearance: "外观", General: "通用" });
		} catch (caught) {
			error = caught;
		}
		notStrictEqual(error, undefined);
		strictEqual(tab.appearance.label, beforeTab);
		strictEqual(groups.appearance[0], beforeGroup);
	});

	test("keeps dynamic descriptions live and avoids partial translation on a locked field", () => {
		const { host, setting, groupList } = createFixture();
		let shortcut = "Esc";
		Object.defineProperty(setting.ui, "description", {
			configurable: true,
			enumerable: true,
			get() { return `Press ${shortcut} to cancel`; },
		});
		const dict = { Appearance: "外观", General: "通用", "Press Esc to cancel": "按 Esc 取消", "Press Ctrl+C to cancel": "按 Ctrl+C 取消" };
		translateSettings(host, dict);
		strictEqual(setting.ui.description, "按 Esc 取消");
		shortcut = "Ctrl+C";
		strictEqual(setting.ui.description, "按 Ctrl+C 取消");
		translateSettings(host, dict);
		const locked = createFixture();
		Object.defineProperty(locked.setting.ui, "description", { value: "Choose a theme", configurable: false, writable: false });
		throws(() => translateSettings(locked.host, { Appearance: "外观", General: "通用", "Choose a theme": "选择主题" }));
		const lockedTab = locked.host.tabMetadata;
		if (!lockedTab || typeof lockedTab !== "object" || !("appearance" in lockedTab)) throw new Error("missing tab metadata");
		const appearance = lockedTab.appearance;
		if (!appearance || typeof appearance !== "object" || !("label" in appearance)) throw new Error("missing tab label");
		strictEqual(appearance.label, "Appearance");
		strictEqual(locked.groupList[0], "General");
		strictEqual(groupList[0], "通用");
	});
	test("does not update a wrapped getter dictionary when later metadata is invalid", () => {
		const { host, setting } = createFixture();
		let description = "Press Esc to cancel";
		Object.defineProperty(setting.ui, "description", {
			configurable: true,
			enumerable: true,
			get() { return description; },
		});
		const firstDictionary = {
			Appearance: "外观",
			General: "通用",
			Theme: "主题",
			"Press Esc to cancel": "按 Esc 取消",
		};
		translateSettings(host, firstDictionary);
		const installedGetter = Object.getOwnPropertyDescriptor(setting.ui, "description")?.get;

		const lateUi = { tab: "appearance", group: "通用", label: "Locked", description: "Choose a theme" };
		Object.defineProperty(lateUi, "description", {
			configurable: false,
			enumerable: true,
			value: "Choose a theme",
			writable: false,
		});
		const invalidHost: TranslationHost = {
			...host,
			orderedSettings: () => [setting, { id: "appearance.locked", ui: lateUi }],
		};
		throws(() => translateSettings(invalidHost, {
			"外观": "第二外观",
			"通用": "第二组",
			"主题": "第二主题",
			"Press Esc to cancel": "第二次翻译",
			"Choose a theme": "锁定设置",
		}));

		strictEqual(setting.ui.description, "按 Esc 取消");
		strictEqual(Object.getOwnPropertyDescriptor(setting.ui, "description")?.get, installedGetter);
	});

	test("keeps a configurable getter live after an initial dictionary miss", () => {
		const { host, setting } = createFixture();
		let description = "Unlisted";
		const getter = function (this: { source?: string }): string {
			return this.source ?? description;
		};
		const setter = function (value: string): void {
			description = value;
		};
		Object.defineProperty(setting.ui, "description", {
			configurable: true,
			enumerable: false,
			get: getter,
			set: setter,
		});
		const dictionary = {
			Appearance: "外观",
			General: "通用",
			"Press Esc to cancel": "按 Esc 取消",
		};

		translateSettings(host, dictionary);
		const installedDescriptor = Object.getOwnPropertyDescriptor(setting.ui, "description");
		const installedGetter = installedDescriptor?.get;
		notStrictEqual(installedGetter, getter);
		strictEqual(installedDescriptor?.set, setter);
		strictEqual(installedDescriptor?.enumerable, false);
		strictEqual(installedGetter?.call({ source: "Press Esc to cancel" }), "按 Esc 取消");
		strictEqual(setting.ui.description, "Unlisted");

		translateSettings(host, dictionary);
		strictEqual(Object.getOwnPropertyDescriptor(setting.ui, "description")?.get, installedGetter);
		setting.ui.description = "Press Esc to cancel";
		strictEqual(setting.ui.description, "按 Esc 取消");
		setting.ui.description = "Unlisted";
		strictEqual(setting.ui.description, "Unlisted");
	});
});
