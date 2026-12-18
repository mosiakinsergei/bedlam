import { describe, expect, it } from "vitest";
import { parseRenderSettings } from "./render-settings";
import { parseStaticSettings } from "./static";

describe("saved logo shadow before the opacity sliders", () => {
	it("keeps a static logo shadow switched off", () => {
		const off = parseStaticSettings(JSON.stringify({ all: { logoShadow: 0 } }));
		expect(off.all).toEqual({ logoShadowOpacity: 0 });
		const on = parseStaticSettings(JSON.stringify({ all: { logoShadow: 1 } }));
		expect(on.all).toEqual({});
	});

	it("turns the video multiplier into the same opacity", () => {
		const s = parseRenderSettings(
			JSON.stringify({ all: { logoShadow: 0 }, square: { logoShadow: 2 } }),
		);
		expect(s.all).toEqual({ logoShadowOpacity: 0 });
		expect(s.square?.logoShadowOpacity).toBeCloseTo(0.44);
	});

	it("prefers an opacity already set", () => {
		const s = parseRenderSettings(
			JSON.stringify({ all: { logoShadow: 0, logoShadowOpacity: 0.5 } }),
		);
		expect(s.all).toEqual({ logoShadowOpacity: 0.5 });
	});
});
