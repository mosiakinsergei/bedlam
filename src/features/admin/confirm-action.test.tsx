// @vitest-environment jsdom
import "../../../test/dom-setup";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({}) }));

import { ConfirmAction } from "./admin-ui";

test("the dialog stays open and busy until the action settles", async () => {
	let finish = () => {};
	const onConfirm = vi.fn(
		() =>
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
	);
	render(
		<ConfirmAction
			trigger={<button type="button">Delete logo</button>}
			title="Delete logo?"
			description="The file is removed."
			confirmLabel="Delete file"
			onConfirm={onConfirm}
		/>,
	);
	await userEvent.click(screen.getByRole("button", { name: "Delete logo" }));
	const confirm = screen.getByRole("button", { name: "Delete file" });
	await userEvent.click(confirm);
	await userEvent.click(confirm);
	expect(onConfirm).toHaveBeenCalledTimes(1);
	expect(screen.getByRole("alertdialog")).toBeTruthy();
	expect(screen.getByRole("button", { name: "Cancel" })).toHaveProperty(
		"disabled",
		true,
	);
	finish();
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
});

test("it opens from state when there is no trigger", async () => {
	const onOpenChange = vi.fn();
	render(
		<ConfirmAction
			open
			onOpenChange={onOpenChange}
			title="Replace logo?"
			description="The current file can't be brought back."
			confirmLabel="Replace file"
			onConfirm={() => {}}
		/>,
	);
	await userEvent.click(screen.getByRole("button", { name: "Replace file" }));
	await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
});
