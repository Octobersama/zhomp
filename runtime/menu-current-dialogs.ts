import { WELCOME_MENU_TEXT_KEYS } from "./menu-welcome";
import { withMenuVariant, type MenuModule, type MenuPatch } from "./menu-catalog";

const textKeys = new Set<string>();

function text(source: string, values?: string): string {
	textKeys.add(source);
	return `__zhompMenuText(${JSON.stringify(source)}${values === undefined ? "" : `, { ${values} }`})`;
}

function patch(before: string, after: string, count = 1): MenuPatch {
	return { before, after, count };
}

/** Only call for literals whose every occurrence in the named module is fixed display copy. */
function fixed(source: string, count = 1): MenuPatch {
	return patch(JSON.stringify(source), text(source), count);
}

function attribute(name: string, source: string, count = 1): MenuPatch {
	return patch(`${name}=${JSON.stringify(source)}`, `${name}={${text(source)}}`, count);
}

function template(source: string, values?: string): string {
	return "${" + text(source, values) + "}";
}

function module(path: string, patches: readonly MenuPatch[]): MenuModule {
	return { root: "agent", path: `src/${path}`, patches };
}

const ask: readonly MenuPatch[] = [
	patch('const OTHER_LABEL = "Other…";', `const OTHER_LABEL = ${text("Other…")};`),
	patch(
		'\treturn disambiguateDisplayLabels(badged, [OTHER_OPTION, ...GUEST_ACTION_LABELS]);\n}',
		'\tconst labels = disambiguateDisplayLabels(badged, [OTHER_OPTION, ...GUEST_ACTION_LABELS]);\n' +
		'\treturn disambiguateDisplayLabels(labels.map((label, index) => localizedRecommendedLabel(question, index, label)),\n' +
		`\t\t[OTHER_OPTION, ${text("Other (type your own)")}, OTHER_LABEL, ...GUEST_ACTION_LABELS]);\n}\n\n` +
		'function localizedRecommendedLabel(question: ExtensionAskDialogQuestion, index: number, label: string): string {\n' +
		'\tconst option = question.options[index];\n' +
		'\tif (!option || question.recommended !== index) return label;\n' +
		'\tconst base = sanitizeCarriageReturns(option.label);\n' +
		'\tif (base.endsWith(RECOMMENDED_SUFFIX) || label.slice(base.length, base.length + RECOMMENDED_SUFFIX.length) !== RECOMMENDED_SUFFIX) return label;\n' +
		`\treturn label.slice(0, base.length) + ${text(" (Recommended)")} + label.slice(base.length + RECOMMENDED_SUFFIX.length);\n}`,
	),
	patch(
		'\tconst badged = question.recommended === index && label.endsWith(RECOMMENDED_SUFFIX);\n\treturn inlineCodeSpans(badged ? label.slice(0, -RECOMMENDED_SUFFIX.length) : label);',
		'\tif (question.recommended !== index) return inlineCodeSpans(label);\n' +
		'\tconst base = sanitizeCarriageReturns(question.options[index]!.label);\n' +
		'\tif (base.endsWith(RECOMMENDED_SUFFIX) && label.startsWith(base))\n' +
		'\t\treturn inlineCodeSpans(label.slice(0, base.length - RECOMMENDED_SUFFIX.length) + label.slice(base.length));\n' +
		`\tconst suffix = ${text(" (Recommended)")};\n` +
		'\treturn inlineCodeSpans(label.slice(base.length, base.length + suffix.length) === suffix\n' +
		'\t\t? label.slice(0, base.length) + label.slice(base.length + suffix.length) : label);',
	),
	patch('label: OTHER_OPTION, optionIndex: undefined', `label: ${text("Other (type your own)")}, optionIndex: undefined`),
	patch('`Other: “${inlineText(state.customInput)}”`', text("Other: “{answer}”", "answer: inlineText(state.customInput)")),
	patch('title: "Custom answer", question: question.question', `title: ${text("Custom answer")}, question: question.question`),
	patch('title: `Note for ${row.label}`, question: question.question', `title: ${text("Note for {option}", "option: row.label")}, question: question.question`),
	attribute("title", "Show every option"),
	attribute("title", "Answer this question"),
	patch('detail.push({ t: "Type your own answer" })', `detail.push({ t: ${text("Type your own answer")} })`),
	patch('? [{ t: "Recommended" }]', `? [{ t: ${text("Recommended")} }]`),
	patch('spans={[{ s: "accent", t: "ask" }]}', `spans={[{ s: "accent", t: ${text("Ask")} }]}`),
	patch('t: `${answered} of ${total} answered`', `t: ${text("{answered} of {total} answered", "answered, total")}`),
	attribute("label", "Note"),
	attribute("title", "Add a note to the highlighted answer  n"),
	attribute("label", "Cancel"),
	attribute("title", "Cancel without answering"),
	attribute("label", "Submit"),
	attribute("title", "Submit the answers"),
];

const askStyle: readonly MenuPatch[] = [
	patch('"  ✎ note"', '`  ✎ ' + template("note") + '`'),
	patch('const head = model.remaining === undefined ? "Ask" : `Ask (${model.remaining}s)`;',
		`const head = model.remaining === undefined ? ${text("Ask")} : ${text("Ask ({seconds}s)", "seconds: model.remaining")};`),
	patch('return `${head} · ${answered} of ${total} answered`;',
		'return `${head} · ' + template("{answered} of {total} answered", "answered, total") + '`;'),
	patch('`${model.remaining === undefined ? "Ask" : `Ask (${model.remaining}s)`} hidden:`',
		'`${model.remaining === undefined ? ' + text("Ask") + ' : ' + text("Ask ({seconds}s)", "seconds: model.remaining") + '} ' + template("hidden:") + '`'),
	patch('` (+${model.questions.length - 1} more)`', text(" (+{count} more)", "count: model.questions.length - 1")),
	patch('` · ${show} show · ${bindingGlyph("tui.select.cancel", "escape")} composer`',
		'` · ${show} ' + template("show") + ' · ${bindingGlyph("tui.select.cancel", "escape")} ' + template("composer") + '`'),
];

const form: readonly MenuPatch[] = [
	patch('`▣ ${block.alt} — couldn\'t load: ${media.message}`', text("▣ {name} — couldn't load: {reason}", "name: block.alt, reason: media.message")),
	patch('`▣ ${block.alt} — loading…`', text("▣ {name} — loading…", "name: block.alt")),
	fixed("  ✎ draft · "),
	fixed("Other: "),
	fixed("Other…"),
	attribute("placeholder", "type your own"),
	patch('`Note for ${flattenLine(spansText(field.options[note.option]!.label))}`', text("Note for {option}", "option: flattenLine(spansText(field.options[note.option]!.label))")),
	attribute("title", "Answer this question"),
	patch('field.placeholder || "type your answer"', `field.placeholder || ${text("type your answer")}`),
	attribute("label", "Keep"),
	patch('`Keep  ${keyTitle(actionKeyId("tui.select.cancel", "escape"))}`', text("Keep  {key}", 'key: keyTitle(actionKeyId("tui.select.cancel", "escape"))')),
	attribute("label", "Save"),
	patch('`Save  ${keyTitle(actionKeyId("tui.input.submit", "enter"))}`', text("Save  {key}", 'key: keyTitle(actionKeyId("tui.input.submit", "enter"))')),
	patch('`Submits these answers in ${Math.ceil(props.remaining / 1000)}s`', text("Submits these answers in {seconds}s", "seconds: Math.ceil(props.remaining / 1000)")),
	attribute("label", "Cancel"),
	attribute("title", "Cancel"),
	attribute("label", "Note"),
	patch('`Add a note to the highlighted answer  ${keyLabel(noteKeys.join("+"))}`', text("Add a note to the highlighted answer  {key}", 'key: keyLabel(noteKeys.join("+"))')),
	attribute("label", "Submit"),
	patch('title={enterSubmits ? `Submit  ${keyTitle(actionKeyId("tui.select.confirm", "enter"))}` : "Submit"}',
		`title={enterSubmits ? ${text("Submit  {key}", 'key: keyTitle(actionKeyId("tui.select.confirm", "enter"))')} : ${text("Submit")}}`),
	patch('spans={[{ s: "accent", t: "ask" }]}', `spans={[{ s: "accent", t: ${text("Ask")} }]}`),
];

const formModel: readonly MenuPatch[] = [
	patch('label: `Other: ${typed}`', `label: ${text("Other: {answer}", "answer: typed")}`),
	patch('return `${named.filter(index => this.answered(index)).length} of ${named.length} answered`;',
		`return ${text("{answered} of {total} answered", "answered: named.filter(index => this.answered(index)).length, total: named.length")};`),
];

const formData: readonly MenuPatch[] = [
	patch('return isArrayChoice(field) ? "Select at least one" : "Required";', `return isArrayChoice(field) ? ${text("Select at least one")} : ${text("Required")};`),
	patch('return field.required ? "Required" : undefined;', `return field.required ? ${text("Required")} : undefined;`),
	fixed("Enter a number"),
	patch('`Must be at least ${field.min}`', text("Must be at least {value}", "value: field.min")),
	patch('`Must be at most ${field.max}`', text("Must be at most {value}", "value: field.max")),
	patch('`Needs at least ${field.minLength} characters`', text("Needs at least {count} characters", "count: field.minLength")),
	patch('`At most ${field.maxLength} characters`', text("At most {count} characters", "count: field.maxLength")),
	fixed("Enter an email address"),
	fixed("Enter a full URL"),
	patch('`Must match ${field.pattern.length > 40 ? `${field.pattern.slice(0, 39)}…` : field.pattern}`',
		text("Must match {pattern}", 'pattern: field.pattern.length > 40 ? `${field.pattern.slice(0, 39)}…` : field.pattern')),
];

const formStyle: readonly MenuPatch[] = [
	patch('return `enter save · blank removes · esc keep${chosen ? "" : " · sent only if chosen"}`;',
		'return `enter ' + template("save") + ' · ' + template("blank removes") + ' · esc ' + template("keep") + '${chosen ? "" : ' + text(" · sent only if chosen") + '}`;'),
	patch('` · ${formatKeyHint(noteKey)} note`', '` · ${formatKeyHint(noteKey)} ' + template("note") + '`'),
	patch('`${upDown} highlight · ${enter} choose${note} · ${cancel} close`', text("{keys} highlight · {enter} choose{note} · {cancel} close", "keys: upDown, enter, note, cancel")),
	patch('const next = model.sole ? "submit" : "next";', `const next = model.sole ? ${text("submit")} : ${text("next")};`),
	patch('action = `${enter} submit`', 'action = `${enter} ' + template("submit") + '`'),
	patch('`${formatKeyHint("space")} open · ${formatKeyHint("left")}/${formatKeyHint("right")} change · ${enter} ${next}`',
		text("{space} open · {left}/{right} change · {enter} {next}", 'space: formatKeyHint("space"), left: formatKeyHint("left"), right: formatKeyHint("right"), enter, next')),
	patch('action = `type your own · ${enter} ${next}`', 'action = `' + template("type your own") + ' · ${enter} ${next}`'),
	patch('`${formatKeyHint("space")} toggle · ${enter} ${next}`', text("{space} toggle · {enter} {next}", 'space: formatKeyHint("space"), enter, next')),
	patch('`${enter} ${model.sole ? "submit" : "choose"}`', '`${enter} ${model.sole ? ' + text("submit") + ' : ' + text("choose") + '}`'),
	patch('`${upDown} move`', '`${upDown} ' + template("move") + '`'),
	patch('`${formatKeyHint("tab")} next field`', text("{key} next field", 'key: formatKeyHint("tab")')),
	patch('`${cancel} composer${hide ? ` · ${hide} hide` : ""}`', '`${cancel} ' + template("composer") + '${hide ? ` · ${hide} ' + template("hide") + '` : ""}`'),
	patch('`${keys} question`', '`${keys} ' + template("question") + '`'),
	patch('`couldn\'t load: ${media.message}`', text("couldn't load: {reason}", "reason: media.message")),
	fixed("loading…"),
	patch('field.placeholder || "type your answer"', `field.placeholder || ${text("type your answer")}`),
	fixed("Other: "),
	fixed("type your own", 2),
	fixed("  ✎ note", 2),
	fixed("  ✎ draft", 2),
	patch('`Note for ${label} · ${noteEditHint(model)}`', text("Note for {option}", "option: label") + ' + ` · ${noteEditHint(model)}`', 2),
	patch('`  ${errors} flagged`', '`  ' + template("{count} flagged", "count: errors") + '`'),
	fixed("❯ Submit"),
	fixed("  Submit"),
	patch('look.title ?? "Ask"', `look.title ?? ${text("Ask")}`),
	patch('`${title(look)} hidden:`', '`${title(look)} ' + template("hidden:") + '`'),
	patch('` (+${total - 1} more)`', text(" (+{count} more)", "count: total - 1")),
	patch('` · ${show} show · ${bindingGlyph("tui.select.cancel", "escape")} composer`',
		'` · ${show} ' + template("show") + ' · ${bindingGlyph("tui.select.cancel", "escape")} ' + template("composer") + '`'),
];

const approval: readonly MenuPatch[] = [
	patch('const onceLabel = grants.length > 0 ? "Approve Once" : "Approve";', `const onceLabel = grants.length > 0 ? ${text("Approve Once")} : ${text("Approve")};`),
	patch('`${glyph} Remember across sessions`', '`${glyph} ' + template("Remember across sessions") + '`'),
	patch('return "Deny";', `return ${text("Deny")};`),
	patch('label={() => (expanded() ? "Less" : "Details")}', `label={() => (expanded() ? ${text("Less")} : ${text("Details")})}`),
	patch('title={() => `${expanded() ? "Summarize" : "Show every detail of"} this call  ${keyTitle(expandKey)}`}',
		`title={() => expanded() ? ${text("Summarize this call  {key}", "key: keyTitle(expandKey)")} : ${text("Show every detail of this call  {key}", "key: keyTitle(expandKey)")}}`),
	attribute("label", "Deny"),
	patch('`Deny this call  ${keyTitle(actionKeyId("tui.select.cancel", "escape"))}`', text("Deny this call  {key}", 'key: keyTitle(actionKeyId("tui.select.cancel", "escape"))')),
	patch('`Approve this call  ${keyTitle(appApproveKeys()[0] ?? "ctrl+enter")}`', text("Approve this call  {key}", 'key: keyTitle(appApproveKeys()[0] ?? "ctrl+enter")')),
];

const approvalStyle: readonly MenuPatch[] = [
	fixed("Deny and send message"),
	patch('`${keyLabels(theme, appApproveKeys())} approve`', '`${keyLabels(theme, appApproveKeys())} ' + template("approve") + '`'),
	patch('`${bindingGlyph("tui.select.cancel", "escape", theme)} deny`', '`${bindingGlyph("tui.select.cancel", "escape", theme)} ' + template("deny") + '`'),
	patch('`${bindingGlyph("tui.input.submit", "enter", theme)} deny and send`', '`${bindingGlyph("tui.input.submit", "enter", theme)} ' + template("deny and send") + '`'),
	patch('`${selectNavGlyphs(theme)} choose`', '`${selectNavGlyphs(theme)} ' + template("choose") + '`'),
	patch('`${bindingGlyph("tui.select.confirm", "enter", theme)} select`', '`${bindingGlyph("tui.select.confirm", "enter", theme)} ' + template("select") + '`'),
	patch('`${expandKeyLabel(theme)} ${term.expanded ? "less" : "details"}`', '`${expandKeyLabel(theme)} ${term.expanded ? ' + text("less") + ' : ' + text("details") + '}`'),
	patch('`${bindingGlyph("tui.select.pageUp", "pageUp", theme)}/${bindingGlyph("tui.select.pageDown", "pageDown", theme)} scroll`',
		'`${bindingGlyph("tui.select.pageUp", "pageUp", theme)}/${bindingGlyph("tui.select.pageDown", "pageDown", theme)} ' + template("scroll") + '`'),
	fixed("type to deny and steer"),
];

const hookSelector: readonly MenuPatch[] = [
	patch('export interface HookSelectorOption {\n\tlabel: string;\n\tdescription?: string;\n}',
		'export interface HookSelectorOption {\n\tlabel: string;\n\tdescription?: string;\n\tdisplayLabel?: string;\n}'),
	patch('return description ? { label: option.label, description } : { label: option.label };',
		'const display = typeof option.displayLabel === "string" ? { displayLabel: option.displayLabel } : {};\n\treturn description ? { label: option.label, description, ...display } : { label: option.label, ...display };'),
	patch('return { label: option.label, description: option.description, disabled: disabled.has(index), marker };',
		'return { label: option.displayLabel ?? option.label, description: option.description, disabled: disabled.has(index), marker };'),
	patch('label: plainInlineMarkdown(option.label),', 'label: plainInlineMarkdown(option.displayLabel ?? option.label),'),
	patch('const text = plainInlineMarkdown(option.label);', 'const text = plainInlineMarkdown(option.displayLabel ?? option.label);'),
	attribute("noun", "options"),
	attribute("empty", "No matching options", 2),
	patch('pickerAction("confirm", "Select", confirmKbd()', `pickerAction("confirm", ${text("Select")}, confirmKbd()`),
	fixed("Search: "),
	patch('], "navigate")', `], ${text("navigate")})`),
	patch('hint([confirmKbd()], "select")', `hint([confirmKbd()], ${text("select")})`),
	patch('hint([cancelKbd()], "cancel")', `hint([cancelKbd()], ${text("cancel")})`),
];

const hookStyle: readonly MenuPatch[] = [
	fixed("  No matching options"),
	patch('`${shown}/${options.length} of ${term.total}`', text("{shown}/{matches} of {total}", "shown, matches: options.length, total: term.total")),
	patch('`  (${total})  Search: `', '`  (${total})  ' + template("Search:") + ' `'),
	patch('`  (${total})  Type to search`', '`  (${total})  ' + template("Type to search") + '`'),
	patch('`${selectNavGlyphs()} navigate  ${bindingGlyph("tui.select.confirm", "enter")} select  ${bindingGlyph("tui.select.cancel", "escape")} cancel`',
		'`${selectNavGlyphs()} ' + template("navigate") + '  ${bindingGlyph("tui.select.confirm", "enter")} ' + template("select") + '  ${bindingGlyph("tui.select.cancel", "escape")} ' + template("cancel") + '`'),
];

const hookDialogs: readonly MenuPatch[] = [
	attribute("label", "Cancel"),
	patch('`Cancel  ${keyTitle(key)}`', text("Cancel  {key}", "key: keyTitle(key)")),
	attribute("title", "Cancels when the time runs out; typing restarts it"),
	attribute("label", "Submit", 2),
	patch('`Submit  ${keyTitle(submitKey)}`', text("Submit  {key}", "key: keyTitle(submitKey)")),
	patch('const placeholder = prompt ? "Type your answer" : "Type here";', `const placeholder = prompt ? ${text("Type your answer")} : ${text("Type here")};`),
	attribute("label", "Open in editor"),
	patch('`Edit in your external editor  ${keyTitle(externalKey)}`', text("Edit in your external editor  {key}", "key: keyTitle(externalKey)")),
	patch('`Submit  ${keyTitle("enter")} · New line  ${keyTitle("shift+enter")}`', text("Submit  {submit} · New line  {newline}", 'submit: keyTitle("enter"), newline: keyTitle("shift+enter")')),
	patch('`Submit  ${keyTitle(followUpKey)} · New line  ${keyTitle("enter")}`', text("Submit  {submit} · New line  {newline}", 'submit: keyTitle(followUpKey), newline: keyTitle("enter")')),
];

const hookDialogStyle: readonly MenuPatch[] = [
	patch('`${bindingGlyph("tui.input.submit", "enter", theme)} submit  ${interruptGlyph(theme)} cancel`',
		'`${bindingGlyph("tui.input.submit", "enter", theme)} ' + template("submit") + '  ${interruptGlyph(theme)} ' + template("cancel") + '`'),
	patch('`${cancel} cancel  ${keyLabel(theme, appExternalEditorKeys()[0] ?? "ctrl+g")} external editor`',
		'`${cancel} ' + template("cancel") + '  ${keyLabel(theme, appExternalEditorKeys()[0] ?? "ctrl+g")} ' + template("external editor") + '`'),
	patch('`${keyLabel(theme, "enter")} or ${keyLabel(theme, followUp[0]!)} submit  ${tail}`',
		text("{enter} or {followUp} submit  {tail}", 'enter: keyLabel(theme, "enter"), followUp: keyLabel(theme, followUp[0]!), tail')),
	patch('`${keyLabels(theme, followUp)} submit  ${tail}`', '`${keyLabels(theme, followUp)} ' + template("submit") + '  ${tail}`'),
];

const wizard: readonly MenuPatch[] = [
	patch('`${keyLabel(actionKeyId("tui.select.up", "up"))}/${keyLabel(actionKeyId("tui.select.down", "down"))} select · ${keyLabel(actionKeyId("tui.select.confirm", "enter"))} confirm · ${keyLabel(actionKeyId("tui.select.cancel", "escape"))} skip · ${keyLabel("ctrl+c")} exit setup`',
		text("{navKeys} select · {confirm} confirm · {skip} skip · {exit} exit setup", 'navKeys: `${keyLabel(actionKeyId("tui.select.up", "up"))}/${keyLabel(actionKeyId("tui.select.down", "down"))}`, confirm: keyLabel(actionKeyId("tui.select.confirm", "enter")), skip: keyLabel(actionKeyId("tui.select.cancel", "escape")), exit: keyLabel("ctrl+c")')),
	patch('`Setup step ${model.index() + 1} of ${model.scenes.length}`', text("Setup step {current} of {total}", "current: model.index() + 1, total: model.scenes.length")),
	patch('t: "Setup"', `t: ${text("Setup")}`),
	attribute("label", "Exit setup"),
	patch('`Exit setup  ${keyTitle("ctrl+c")}`', text("Exit setup  {key}", 'key: keyTitle("ctrl+c")')),
	patch(`t: "You're all set"`, `t: ${text("You're all set")}`),
	fixed("Default model"),
	fixed("Starting omp…"),
];

const composer: readonly MenuPatch[] = [
	fixed("Choose composer shape"),
	fixed("Pick the prompt and status line layout for your workflow."),
	patch('step: "Composer"', `step: ${text("Composer")}`),
	patch('`Select a layout; live preview updates below. Press ${keyLabel(actionKeyId("tui.select.confirm", "enter"))} to confirm.`',
		text("Select a layout; live preview updates below. Press {confirm} to confirm.", 'confirm: keyLabel(actionKeyId("tui.select.confirm", "enter"))')),
	fixed("Preview:"),
];

const glyph: readonly MenuPatch[] = [
	fixed("Choose glyph mode"),
	fixed("Pick the row that renders cleanly in your terminal."),
	patch('step: "Symbols"', `step: ${text("Symbols")}`),
	fixed("If a row shows boxes, tofu, or misaligned icons, pick another."),
];

const setupModel: readonly MenuPatch[] = [
	patch('title: "Choose your default model"', `title: ${text("Choose your default model")}`),
	attribute("title", "Choose your default model"),
	fixed("Search configured models and save the model used for new sessions."),
	patch('step: "Model"', `step: ${text("Model")}`),
	patch('`Saving ${target} as the default model…`', text("Saving {model} as the default model…", "model: target")),
	fixed("Discovering available models…"),
	patch('`Type to search. ${keyLabel(actionKeyId("tui.select.confirm", "enter"))} saves the highlighted model as your default.`',
		text("Type to search. {enter} saves the highlighted model as your default.", 'enter: keyLabel(actionKeyId("tui.select.confirm", "enter"))')),
	patch('pickerAction("skip", "Skip",', `pickerAction("skip", ${text("Skip")},`),
	patch('pickerAction("retry", "Retry",', `pickerAction("retry", ${text("Retry")},`),
	patch('pickerAction("save", "Set as default",', `pickerAction("save", ${text("Set as default")},`),
	patch('label: "Saving…", disabled: "Saving the default model"', `label: ${text("Saving…")}, disabled: ${text("Saving the default model")}`),
	patch('disabled: "No model highlighted"', `disabled: ${text("No model highlighted")}`),
	patch('rest: filtering ? "Matches" : "All models"', `rest: filtering ? ${text("Matches")} : ${text("All models")}`),
	patch('[{ t: "Saving " }, { s: "mono", t: target }, { t: " as your default model…" }]',
		`[{ t: ${text("Saving ")} }, { s: "mono", t: target }, { t: ${text(" as your default model…")} }]`),
	patch('`Couldn\'t save the default model: ${error}`', text("Couldn't save the default model: {error}", "error")),
	fixed("Looking for more models…"),
	fixed("Used by new sessions. Change it with /model."),
	attribute("noun", "models"),
	attribute("placeholder", "Search models…"),
	attribute("empty", "No models yet. Skip this step and run /login to sign in to a provider."),
];

const signIn: readonly MenuPatch[] = [
	fixed("Sign in to your providers"),
	patch('`${currentTheme().symbols.symbol("status.success")} Signed in to ${outcome.provider}`',
		'`${currentTheme().symbols.symbol("status.success")} ' + template("Signed in to {provider}", "provider: outcome.provider") + '`'),
	patch('`Credentials saved to ${getAgentDbPath()}`', text("Credentials saved to {path}", "path: getAgentDbPath()")),
	patch('`Login failed: ${outcome.message}`', text("Login failed: {error}", "error: outcome.message")),
	patch('`Choose another provider or press ${doneKeyLabel()} to continue.`', text("Choose another provider or press {key} to continue.", "key: doneKeyLabel()")),
	patch('`Sign in to one or more providers. Press ${doneKeyLabel()} when you\'re done.`', text("Sign in to one or more providers. Press {cancel} when you're done.", "cancel: doneKeyLabel()")),
	patch('step: "Sign in"', `step: ${text("Sign in")}`),
	patch('`Signed in to ${last.provider}.`', text("Signed in to {provider}.", "provider: last.provider")),
	fixed(" Add another provider or continue."),
	patch('`Couldn\'t sign in to ${last.provider}: ${last.message}`', text("Couldn't sign in to {provider}: {error}", "provider: last.provider, error: last.message")),
	fixed("You can connect more than one."),
	patch('label: signedIn() ? "Continue" : "Skip"', `label: signedIn() ? ${text("Continue")} : ${text("Skip")}`),
	patch('`Paste the address from your browser (or the code it shows), then press ${keyLabel(actionKeyId("tui.input.submit", "enter"))}:`',
		text("Paste the address from your browser (or the code it shows), then press {enter}:", 'enter: keyLabel(actionKeyId("tui.input.submit", "enter"))')),
];

const setupTheme: readonly MenuPatch[] = [
	fixed("Match terminal"), fixed("Titanium in dark terminals, Light in light terminals"),
	fixed("Default dark theme"), fixed("Default light theme"),
	fixed("Colorblind colors"), fixed("Adjust red/green contrast"),
	fixed("ANSI-safe"), fixed("ASCII glyphs with the dark terminal theme"),
	fixed("Browse all…"), fixed("Show every built-in and custom theme"),
	fixed("Ask anything, edit files, run tools"),
	patch('detail: "current"', `detail: ${text("current")}`),
	patch('`Failed to load themes: ${error instanceof Error ? error.message : String(error)}`', text("Failed to load themes: {error}", "error: error instanceof Error ? error.message : String(error)")),
	patch('`${symbol("status.success")} success`', '`${symbol("status.success")} ' + template("success") + '`'),
	patch('`${symbol("status.warning")} warning`', '`${symbol("status.warning")} ' + template("warning") + '`'),
	patch('`${symbol("status.error")} error`', '`${symbol("status.error")} ' + template("error") + '`'),
	patch('t: "accent"', `t: ${text("accent")}`),
	fixed("Preview"), fixed("Status line"), fixed("Editor"),
	patch('`${keyLabel("enter")} send · ${keyLabel("shift+enter")} newline · / commands`', text("{enter} send · {newline} newline · / commands", 'enter: keyLabel("enter"), newline: keyLabel("shift+enter")')),
	fixed("Pick a theme"),
	fixed("Move through the list to preview; Enter saves the highlighted choice."),
	patch('step: "Theme"', `step: ${text("Theme")}`),
	patch('`Theme changes preview live. Nothing is saved until you press ${keyLabel(actionKeyId("tui.select.confirm", "enter"))}.`', text("Theme changes preview live. Nothing is saved until you press {confirm}.", 'confirm: keyLabel(actionKeyId("tui.select.confirm", "enter"))')),
	patch('`Browsing all themes · ${keyLabel(actionKeyId("tui.select.cancel", "escape"))} returns to curated choices`', text("Browsing all themes · {cancel} returns to curated choices", 'cancel: keyLabel(actionKeyId("tui.select.cancel", "escape"))')),
	patch('`${keyLabel(actionKeyId("tui.select.cancel", "escape"))} skips this step`', text("{cancel} skips this step", 'cancel: keyLabel(actionKeyId("tui.select.cancel", "escape"))')),
	fixed("No matching items"), fixed("No items"),
	patch('`Search: ${model.query()}`', text("Search: {query}", "query: model.query()")),
	fixed("Type to search"), fixed("Loading themes…"),
];

const updates: readonly MenuPatch[] = [
	fixed("Keep omp up to date"), fixed("Choose how new releases reach you."),
	patch('step: "Updates"', `step: ${text("Updates")}`),
	fixed("1 Update automatically"), fixed("Installs in the background; the next launch runs it"),
	fixed("2 Notify me"), fixed("Show a notice on startup; run omp update yourself"),
	fixed("Updates install through whatever installed omp: the standalone binary, Homebrew, mise, bun, or npm. Change this later in /settings."),
];

const welcome: readonly MenuPatch[] = [
	fixed(" next launch"), fixed(" update failed"), fixed(" updating…"), attribute("text", "New"),
];

export const CURRENT_DIALOG_MENU_MODULES: readonly MenuModule[] = [
	module("ui/overlays/panels/ask-dialog.tsx", ask),
	withMenuVariant(module("ui/styles/panels/ask-dialog.ts", askStyle), [], [
		patch('model.expanded ? "collapse" : "expand"', `model.expanded ? ${text("collapse")} : ${text("expand")}`),
	]),
	withMenuVariant(module("ui/forms/html-form/html-form.tsx", form), ["label=\"Cancel\"","title=\"Cancel\"","title={enterSubmits ? `Submit  ${keyTitle(actionKeyId(\"tui.select.confirm\", \"enter\"))}` : \"Submit\"}"], [
		patch("title={enterSubmits ? enterTitle(\"Submit\") : \"Submit\"}", "title={enterSubmits ? enterTitle(__zhompMenuText(\"Submit\")) : __zhompMenuText(\"Submit\")}"),
	]),
	withMenuVariant(module("ui/forms/html-form/model.ts", formModel), [], [
		patch("export const CANCEL_ENTRY: HtmlFormAction = { id: \"cancel\", label: \"Cancel\" };", "export const CANCEL_ENTRY: HtmlFormAction = { id: \"cancel\", label: __zhompMenuText(\"Cancel\") };"),
	]),
	module("tools/html-form/data.ts", formData),
	withMenuVariant(module("ui/styles/forms/html-form.ts", formStyle), ["action = `${enter} submit`","\"❯ Submit\"","\"  Submit\"","`${title(look)} hidden:`"], [
		patch("model.pressed()?.label.toLowerCase() ?? \"submit\"", "model.pressed()?.label.toLowerCase() ?? __zhompMenuText(\"submit\")"),
		patch("`${formatKeyHints([\"left\", \"right\"])} choose · ${press}`", "__zhompMenuText(\"{keys} choose · {action}\", { keys: formatKeyHints([\"left\", \"right\"]), action: press })"),
		patch("entry?.label ?? \"Submit\"", "entry?.label ?? __zhompMenuText(\"Submit\")"),
		patch("`${title} hidden:`", "`${title} ${__zhompMenuText(\"hidden:\")}`"),
	]),
	module("ui/overlays/panels/approval-dialog.tsx", approval),
	module("ui/styles/panels/approval-dialog.ts", approvalStyle),
	module("ui/overlays/pickers/hook-selector.tsx", hookSelector),
	module("ui/styles/pickers/hook.ts", hookStyle),
	module("ui/overlays/panels/select-card.tsx", [
		patch('`Search: ${query}`', text("Search: {query}", "query")),
		fixed("Type to search"), fixed("No matching items"), fixed("No items"),
	]),
	module("ui/overlays/pickers/select-sheet.tsx", [
		patch('closeAction(label = "Close")', `closeAction(label = ${text("Close")})`),
		patch('props.confirmLabel ?? "Select"', `props.confirmLabel ?? ${text("Select")}`),
		patch('props.noun ?? "options"', `props.noun ?? ${text("options")}`),
	]),
	module("ui/overlays/panels/hook-dialogs.tsx", hookDialogs),
	module("ui/styles/panels/hook-dialogs.ts", hookDialogStyle),
	module("ui/setup/wizard.tsx", wizard),
	module("ui/setup/splash.tsx", [fixed("Press"), fixed("to begin")]),
	module("ui/setup/scenes/choice.tsx", [attribute("empty", "No items")]),
	module("ui/setup/scenes/composer.tsx", composer),
	module("ui/setup/scenes/glyph.tsx", glyph),
	module("ui/setup/scenes/model.tsx", setupModel),
	module("ui/setup/scenes/sign-in.tsx", signIn),
	module("ui/setup/scenes/theme.tsx", setupTheme),
	module("ui/setup/scenes/updates.tsx", updates),
	module("ui/styles/setup/scenes.ts", [fixed("Preview:")]),
	module("ui/styles/setup/sign-in.ts", [fixed("Pick a provider to sign in — you can connect more than one.")]),
	module("ui/styles/setup/wizard.ts", [
		patch('`${theme.symbols.symbol("status.success")} Setup saved`', '`${theme.symbols.symbol("status.success")} ' + template("Setup saved") + '`'),
		fixed("Handing off to the normal CLI…"),
	]),
	withMenuVariant(module("ui/styles/setup/splash.ts", [
		patch('`press ${formatKey("enter", { preset: theme.symbols.preset, platform: process.platform })} to skip`', text("press {enter} to skip", 'enter: formatKey("enter", { preset: theme.symbols.preset, platform: process.platform })')),
	]), ["`press ${formatKey(\"enter\", { preset: theme.symbols.preset, platform: process.platform })} to skip`"], [
		patch("enter === \"\" ? \"to skip\" : `press ${enter} to skip`", "enter === \"\" ? __zhompMenuText(\"to skip\") : __zhompMenuText(\"press {enter} to skip\", { enter })"),
	]),
	module("ui/welcome/welcome.tsx", welcome),
	module("ui/welcome/tips.ts", [
		patch('.map(line => line.trim())', '.map(line => __zhompMenuText(line.trim()))'),
		fixed("Please use nerdfont 😭."),
	]),
	module("ui/styles/welcome/welcome.ts", [
		fixed("Tip: "), fixed("NEW!"),
		patch('width - TIP_LABEL.length < 8', 'width - visibleWidth(TIP_LABEL) < 8'),
		patch('visibleWidth(last) + 1 + NEW_TAG.length <= width', 'visibleWidth(last) + 1 + visibleWidth(NEW_TAG) <= width'),
		patch('`${theme.symbols.symbol("status.success")} next launch`', '`${theme.symbols.symbol("status.success")} ' + template("next launch") + '`'),
		patch('`${theme.symbols.symbol("status.warning")} update failed`', '`${theme.symbols.symbol("status.warning")} ' + template("update failed") + '`'),
		fixed("updating…"),
	]),
];

/** Keys used by the fixed source expressions above and the shipped welcome tips. */
export const CURRENT_DIALOG_MENU_TEXT_KEYS: readonly string[] = [
	"to skip",
	"{keys} choose · {action}",
	...textKeys,
	...WELCOME_MENU_TEXT_KEYS,
	"Agent overthinking? Say `chillax` — on models with per-message effort, thinking drops to the lowest level, even mid-turn — watch it glow as you type",
];
