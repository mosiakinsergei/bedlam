import { describe, expect, it } from "vitest";
import { canModify } from "./permissions";

const member = { email: "ana@example.com", isAdmin: false };
const admin = { email: "boss@example.com", isAdmin: true };

describe("canModify", () => {
	it("lets people change what they added", () => {
		expect(canModify(member, "ana@example.com")).toBe(true);
	});

	it("keeps other people's content admin-only", () => {
		expect(canModify(member, "ben@example.com")).toBe(false);
		expect(canModify(admin, "ben@example.com")).toBe(true);
	});

	it("treats content without an owner as admin-only", () => {
		expect(canModify(member, null)).toBe(false);
		expect(canModify(member, undefined)).toBe(false);
		expect(canModify({ email: "", isAdmin: false }, null)).toBe(false);
		expect(canModify(admin, null)).toBe(true);
	});
});
