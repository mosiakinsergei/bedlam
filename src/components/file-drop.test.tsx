// @vitest-environment jsdom
import "../../test/dom-setup";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { FileDrop } from "./file-drop";

const png = () => new File(["a"], "logo.png", { type: "image/png" });
const doc = () => new File(["a"], "notes.txt", { type: "text/plain" });

function setup(onFiles: (files: File[]) => void) {
	const { container } = render(
		<FileDrop
			multiple
			accept=".png,.jpg"
			title="Drop images here"
			browseLabel="Choose images"
			onFiles={onFiles}
		/>,
	);
	// biome-ignore lint/style/noNonNullAssertion: the picker's own input.
	return container.querySelector<HTMLInputElement>('input[type="file"]')!;
}

test("the picker is a named button", () => {
	setup(vi.fn());
	expect(screen.getByRole("button", { name: "Choose images" })).toBeTruthy();
});

const pick = (input: HTMLInputElement, files: File[]) =>
	fireEvent.change(input, { target: { files } });

test("picked files are handed over and the picker stays empty", () => {
	const onFiles = vi.fn();
	const input = setup(onFiles);
	pick(input, [png()]);
	expect(onFiles).toHaveBeenCalledTimes(1);
	expect(onFiles.mock.calls[0][0].map((f: File) => f.name)).toEqual([
		"logo.png",
	]);
	pick(input, [png()]);
	expect(onFiles).toHaveBeenCalledTimes(2);
});

test("a file of another type is still handed over, to be explained", () => {
	const onFiles = vi.fn();
	const input = setup(onFiles);
	pick(input, [doc()]);
	expect(
		onFiles.mock.calls.flatMap(([files]) => files.map((f: File) => f.name)),
	).toEqual(["notes.txt"]);
});
