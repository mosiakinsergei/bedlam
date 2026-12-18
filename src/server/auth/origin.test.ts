import { describe, expect, it } from "vitest";
import { signInOrigin } from "./origin";

const prod = "https://bedlam.mdesign.team";
const suffix = "-addx-library.mrktng-design.workers.dev";

describe("signInOrigin", () => {
	it("uses the preview host for a version or alias preview URL", () => {
		expect(
			signInOrigin(
				prod,
				suffix,
				"https://b5e0e2db-addx-library.mrktng-design.workers.dev/sign-in",
			),
		).toBe("https://b5e0e2db-addx-library.mrktng-design.workers.dev");
	});

	it("keeps the production origin everywhere else", () => {
		expect(signInOrigin(prod, suffix, `${prod}/sign-in`)).toBe(prod);
		expect(
			signInOrigin(
				prod,
				suffix,
				"https://addx-library.mrktng-design.workers.dev/",
			),
		).toBe(prod);
		expect(
			signInOrigin(
				prod,
				suffix,
				"https://evil.example/-addx-library.mrktng-design.workers.dev",
			),
		).toBe(prod);
		expect(
			signInOrigin(
				prod,
				suffix,
				"https://a.b-addx-library.mrktng-design.workers.dev/",
			),
		).toBe(prod);
		expect(
			signInOrigin(
				prod,
				suffix,
				"http://x-addx-library.mrktng-design.workers.dev/",
			),
		).toBe(prod);
		expect(
			signInOrigin(
				prod,
				"",
				"https://x-addx-library.mrktng-design.workers.dev/",
			),
		).toBe(prod);
		expect(signInOrigin(prod, suffix, undefined)).toBe(prod);
	});
});
