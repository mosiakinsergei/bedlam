// @vitest-environment jsdom
import "../../test/dom-setup";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { SnapSlider, snapTo } from "./snap-slider";

test("a value near a mark lands on it; one further away stays", () => {
	expect(snapTo(0.52, [0, 0.5, 1], 0.03)).toBe(0.5);
	expect(snapTo(0.56, [0, 0.5, 1], 0.03)).toBe(0.56);
	// The nearest mark wins when two are in reach.
	expect(snapTo(0.26, [0.25, 0.28], 0.03)).toBe(0.25);
});

test("it is named by its label and the keys move it step by step, unsnapped", async () => {
	const onValueChange = vi.fn();
	render(
		<SnapSlider
			label="Blur"
			value={0.45}
			min={0}
			max={1}
			step={0.05}
			snaps={[0, 0.5, 1]}
			onValueChange={onValueChange}
		/>,
	);
	const thumb = screen.getByRole("slider", { name: "Blur" });
	thumb.focus();
	await userEvent.keyboard("{ArrowLeft}");
	// 0.4 is not pulled to a mark: only the pointer snaps.
	expect(onValueChange).toHaveBeenLastCalledWith(0.4);
});
