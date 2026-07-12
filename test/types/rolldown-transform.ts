import type { Plugin, TransformResult } from "rolldown";
import type { RolldownTransformOptions, TransformMeta } from "../../src/rolldown-transform.js";
import { rolldownTransform } from "../../src/rolldown-transform.js";

const transform = rolldownTransform({
	filter: { id: /\.[cm]?[jt]sx?$/ },
	async handler(code: string, _id: string, meta: TransformMeta): Promise<TransformResult> {
		meta.magicString.overwrite(0, code.length, "export default true;");

		return { code: meta.magicString };
	},
});

const plugin: Plugin = {
	name: "type-test",
	transform,
};

void plugin;

void ({
	filter: { id: /\.ts$/ },
	handler() {
		return null;
	},
} satisfies RolldownTransformOptions);
