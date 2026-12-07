import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export interface CurrentUiNode {
	readonly kind: string;
	props(): Readonly<Record<string, unknown>>;
	children(): readonly CurrentUiNode[];
}

export interface CurrentUiSnapshot {
	readonly kind: string;
	readonly props: Readonly<Record<string, unknown>>;
	readonly children: readonly CurrentUiSnapshot[];
}

export interface CurrentUiRender {
	readonly text: string;
	readonly snapshot: readonly CurrentUiSnapshot[];
	nodes(kind?: string): readonly CurrentUiNode[];
	dispatch(node: CurrentUiNode, event: Readonly<Record<string, unknown>>): boolean;
	key(node: CurrentUiNode, id: string, text?: string): boolean;
	dispose(): void;
}

export interface CurrentUiFixture {
	readonly theme: unknown;
	hasModule(relativePath: string): boolean;
	loadModule(relativePath: string): Promise<unknown>;
	render(factory: () => unknown, options?: { width?: number; height?: number; now?: number }): CurrentUiRender;
}

interface Surface {
	layer(): readonly CurrentUiNode[];
	dispose(): void;
}

interface TuiModule {
	createSurface(factory: () => { layer: unknown }): Surface;
}

interface RenderModule {
	renderBlock(node: CurrentUiNode, width: number, options: { env: unknown; height: number }): { rows: readonly string[] };
}

interface PaintModule {
	staticEnvironment(theme: unknown, options: { now?: number }): unknown;
}

interface DispatchModule {
	pathTo(roots: readonly CurrentUiNode[], target: CurrentUiNode): CurrentUiNode[];
	keypathOf(path: readonly CurrentUiNode[]): string;
	bubbleEvent(path: readonly CurrentUiNode[], event: Readonly<Record<string, unknown>>): boolean;
	bubbleKey(path: readonly CurrentUiNode[], event: Readonly<Record<string, unknown>>): boolean;
}

function snapshotNode(node: CurrentUiNode): CurrentUiSnapshot {
	return { kind: node.kind, props: node.props(), children: node.children().map(snapshotNode) };
}

/** Real current-host components, resolved props, offline terminal painters and shared event dispatch. */
export async function createCurrentUiFixture(host: { packageDir: string; tuiDir: string }): Promise<CurrentUiFixture> {
	const loadModule = (relativePath: string): Promise<unknown> => import(pathToFileURL(join(host.packageDir, relativePath)).href);
	const loadTui = (relativePath: string): Promise<unknown> => import(pathToFileURL(join(host.tuiDir, "src", relativePath)).href);
	const [tui, renderer, painter, dispatch, themeService, themeRuntime] = await Promise.all([
		loadTui("index.ts") as Promise<TuiModule>,
		loadTui("term/render.ts") as Promise<RenderModule>,
		loadTui("term/paint.ts") as Promise<PaintModule>,
		loadTui("dispatch.ts") as Promise<DispatchModule>,
		loadModule("src/ui/theme/service.ts") as Promise<{ ensureTheme(): void }>,
		loadTui("theme/runtime.ts") as Promise<{ currentTheme(): unknown }>,
	]);
	themeService.ensureTheme();
	return {
		get theme() { return themeRuntime.currentTheme(); },
		loadModule,
		hasModule(relativePath) { return existsSync(join(host.packageDir, relativePath)); },
		render(factory, { width = 180, height = 60, now } = {}) {
			const surface = tui.createSurface(() => ({ layer: factory() }));
			function pathFor(node: CurrentUiNode): CurrentUiNode[] {
				const path = dispatch.pathTo(surface.layer(), node);
				if (path.length === 0) throw new Error("UI event target is not in the mounted surface");
				return path;
			}
			return {
				get text() {
					const env = painter.staticEnvironment(themeRuntime.currentTheme(), { now });
					return surface.layer().flatMap(node => renderer.renderBlock(node, width, { env, height }).rows)
						.map(row => Bun.stripANSI(row)).join("\n");
				},
				get snapshot() { return surface.layer().map(snapshotNode); },
				nodes(kind) {
					const nodes: CurrentUiNode[] = [];
					function visit(node: CurrentUiNode): void {
						if (kind === undefined || node.kind === kind) nodes.push(node);
						for (const child of node.children()) visit(child);
					}
					for (const node of surface.layer()) visit(node);
					return nodes;
				},
				dispatch(node, event) {
					const path = pathFor(node);
					return dispatch.bubbleEvent(path, { ...event, key: dispatch.keypathOf(path) });
				},
				key(node, id, text) {
					return dispatch.bubbleKey(pathFor(node), { id, text, kind: "press", raw: text ?? "" });
				},
				dispose() { surface.dispose(); },
			};
		},
	};
}
