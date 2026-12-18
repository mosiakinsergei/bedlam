import { describe, expect, it } from "vitest";
import { interruptedBySignal, jobOf } from "../render/src/servers";

describe("container_job", () => {
	it("reads the server and the job", () => {
		expect(jobOf("3:4f1c-job")).toEqual({ server: 3, job: "4f1c-job" });
	});

	it("has no job until the server took it", () => {
		expect(jobOf("0:")).toEqual({ server: 0, job: null });
		expect(jobOf(null)).toEqual({ server: null, job: null });
	});

	it("keeps a job from before there were several servers on the old one", () => {
		expect(jobOf("a1b2c3d4-e5f6-7890-abcd-ef0123456789")).toEqual({
			server: null,
			job: "a1b2c3d4-e5f6-7890-abcd-ef0123456789",
		});
	});
});

describe("a render stopped by its server being replaced", () => {
	it("is told apart from a render that failed on its own", () => {
		// Resizer Stories, 2026-10-29, mid-rollout.
		expect(interruptedBySignal("Compositor quit with signal SIGTERM: \n    at file:///app/…")).toBe(true);
		expect(interruptedBySignal("Browser closed: signal SIGKILL")).toBe(true);
		expect(interruptedBySignal("An input file is missing (clip.mp4).")).toBe(false);
		expect(interruptedBySignal(null)).toBe(false);
	});
});
