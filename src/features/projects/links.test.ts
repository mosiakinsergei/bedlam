import { describe, expect, it } from "vitest";
import {
	isAllowedUrl,
	parseAirUrl,
	parseDriveUrl,
	projectLabel,
} from "./links";

describe("external URL validation", () => {
	it("accepts https Air share links on allowed hosts", () => {
		expect(parseAirUrl("https://app.air.inc/a/AbC123")).toBe(
			"https://app.air.inc/a/AbC123",
		);
	});
	it.each([
		"http://app.air.inc/a/AbC123",
		"https://app.air.inc.evil.com/a/x",
		"https://evil.com/?u=https://app.air.inc",
		"https://user:pass@app.air.inc/a/x",
		"javascript:alert(1)",
		"<iframe src=https://app.air.inc/a/x></iframe>",
		"https://app.air.inc:8443/a/x",
	])("rejects %s for Air", (url) => {
		expect(parseAirUrl(url)).toBeNull();
	});
	it("accepts Google Drive and Docs hosts only", () => {
		expect(
			parseDriveUrl("https://drive.google.com/drive/folders/abc"),
		).not.toBeNull();
		expect(parseDriveUrl("https://docs.google.com/file/d/abc")).not.toBeNull();
		expect(parseDriveUrl("https://drive.google.co/drive")).toBeNull();
	});
	it("isAllowedUrl requires an exact host", () => {
		expect(
			isAllowedUrl("https://x.atlassian.net/browse/A-1", ["x.atlassian.net"]),
		).toBe(true);
		expect(
			isAllowedUrl("https://y.atlassian.net/browse/A-1", ["x.atlassian.net"]),
		).toBe(false);
	});
});

describe("projectLabel", () => {
	it("derives a compact label from brand, markets and Jira keys", () => {
		expect(
			projectLabel({
				brandName: "Acme",
				marketCodes: ["uk", "de"],
				jiraKeys: ["ADD-1", "ADD-2"],
			}),
		).toBe("Acme · UK, DE · ADD-1, ADD-2");
	});
});
