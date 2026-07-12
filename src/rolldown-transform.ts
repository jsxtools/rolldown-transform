import type { FunctionPluginHooks, HookFilterExtension, ModuleType, TransformPluginContext, TransformResult } from "rolldown";
import { RolldownMagicString } from "rolldown";
import { parseAst } from "rolldown/parseAst";

/**
 * Wrap a Rolldown transform hook so its metadata APIs also work in Vite and Rollup.
 *
 * The fallback AST and MagicString are created lazily. In a legacy pipeline, a
 * returned RolldownMagicString is converted to code and a source map automatically.
 *
 * @param options Object-form transform hook to wrap.
 * @returns A transform hook compatible with Rolldown, Vite, and Rollup.
 */
export function rolldownTransform<Filter extends TransformFilter = never>(options: RolldownTransformOptions<Filter>): RolldownTransformHook<Filter> {
	const { handler, ...hookOptions } = options;

	return {
		...hookOptions,
		handler(code, id, suppliedMeta) {
			const acceptsMagicString = suppliedMeta !== undefined && "magicString" in suppliedMeta;
			const meta = createTransformMeta(code, id, suppliedMeta);
			const result = handler.call(this as TransformPluginContext, code, id, meta);

			if (acceptsMagicString) {
				return result;
			}

			const promise = result as Promise<TransformResult>;

			if (typeof promise?.then === "function") {
				return promise.then((value) => normalizeLegacyResult(value, id));
			}

			return normalizeLegacyResult(result as TransformResult, id);
		},
	};
}

// #region Helpers

/** Complete transform metadata without replacing metadata already supplied by the host. */
function createTransformMeta(code: string, id: string, suppliedMeta?: TransformInvocationMeta): TransformMeta {
	const hasAst = suppliedMeta !== undefined && "ast" in suppliedMeta;
	const hasMagicString = suppliedMeta !== undefined && "magicString" in suppliedMeta;

	if (typeof suppliedMeta?.moduleType === "string" && hasAst && hasMagicString) {
		return suppliedMeta as TransformMeta;
	}

	const moduleType = suppliedMeta?.moduleType ?? getModuleType(id);
	const meta = Object.create(suppliedMeta ?? null) as TransformMeta;

	Object.defineProperty(meta, "moduleType", { enumerable: true, value: moduleType });

	if (!hasAst) {
		defineLazyProperty(meta, "ast", () => parseAst(code, getParserOptions(moduleType), id));
	}

	if (!hasMagicString) {
		defineLazyProperty(meta, "magicString", () => new RolldownMagicString(code, { filename: id }));
	}

	return meta;
}

/** Define a property that computes and caches its value on first access. */
function defineLazyProperty<Key extends "ast" | "magicString">(target: TransformMeta, key: Key, createValue: () => TransformMeta[Key]): void {
	Object.defineProperty(target, key, {
		configurable: true,
		get() {
			const value = createValue();

			Object.defineProperty(target, key, { value });

			return value;
		},
	});
}

/** Infer a Rolldown module type from a Vite language query or file extension. */
function getModuleType(id: string): ModuleType {
	const language = /(?:[?&]lang(?:uage)?(?:=|\.))(tsx?|jsx?)(?:&|$)/i.exec(id)?.[1]?.toLowerCase();

	if (language === "js" || language === "jsx" || language === "ts" || language === "tsx") {
		return language;
	}

	const extension = /\.([^./]+)$/.exec(id.split(/[?#]/, 1)[0] ?? "")?.[1]?.toLowerCase();

	if (extension === "mjs" || extension === "cjs") return "js";
	if (extension === "mts" || extension === "cts") return "ts";
	if (extension === "txt") return "text";

	return extension ?? "js";
}

/** Select Oxc parser options for a Rolldown module type. */
function getParserOptions(moduleType: ModuleType): { astType: "js" | "ts"; lang: "js" | "jsx" | "ts" | "tsx" } {
	const lang = moduleType === "jsx" ? "jsx" : moduleType === "ts" ? "ts" : moduleType === "tsx" ? "tsx" : "js";

	return { astType: lang.includes("ts") ? "ts" : "js", lang };
}

/** Convert a native MagicString result for a legacy Vite or Rollup pipeline. */
function normalizeLegacyResult(result: TransformResult, id: string): TransformResult {
	if (!result || typeof result !== "object" || typeof result.code !== "object" || result.code?.isRolldownMagicString !== true) return result;

	const { code } = result;

	return {
		...result,
		code: code.toString(),
		map: result.map === undefined ? code.generateMap({ source: id, includeContent: true }).toString() : result.map,
	};
}

// #endregion

// #region Types

/** Metadata passed by a native Rolldown transform invocation. */
type NativeTransformMeta = Parameters<FunctionPluginHooks["transform"]>[2];

/** Native filter syntax accepted by a Rolldown transform hook. */
type TransformFilter = NonNullable<HookFilterExtension<"transform">["filter"]>;

/** Partial metadata that a Rolldown, Vite, or Rollup host may supply. */
type TransformInvocationMeta = { [Key in keyof NativeTransformMeta]?: NativeTransformMeta[Key] | undefined } & {
	readonly ssr?: boolean | undefined;
};

/** Host-specific transform result erased only at the cross-bundler adapter boundary. */
type CompatibleTransformResult = any;

/** Metadata supplied to a wrapped transform in both Rolldown and Vite. */
export type TransformMeta = Omit<NativeTransformMeta, "ast" | "magicString"> &
	Required<Pick<NativeTransformMeta, "ast" | "magicString">> & {
		/** Whether Vite is transforming the module for SSR. */
		readonly ssr?: boolean;
	};

/** A Rolldown transform handler with metadata guaranteed by {@link rolldownTransform}. */
export type TransformHandler = (this: TransformPluginContext, code: string, id: string, meta: TransformMeta) => TransformResult | Promise<TransformResult>;

/** Object-form transform hook accepted by {@link rolldownTransform}. */
export interface RolldownTransformOptions<Filter extends TransformFilter = TransformFilter> {
	/** Let the host skip modules before invoking the handler. */
	filter?: Filter;

	/** Transform handler that always receives complete metadata. */
	handler: TransformHandler;

	/** Run the hook before or after hooks without an explicit order. */
	order?: "pre" | "post" | null;
}

/** A transform hook compatible with Rolldown and Vite plugin objects. */
export type RolldownTransformHook<Filter extends TransformFilter = never> = Omit<RolldownTransformOptions<Filter>, "handler"> & {
	handler: (this: unknown, code: string, id: string, meta?: TransformInvocationMeta) => CompatibleTransformResult;
};

// #endregion
