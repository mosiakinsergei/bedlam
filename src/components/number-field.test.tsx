// @vitest-environment jsdom
import "../../test/dom-setup";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { NumberField } from "./number-field";

function Seconds({
	onChange,
	onCommit,
}: {
	onChange?: (value: number) => void;
	onCommit?: (value: number) => void;
}) {
	const [value, setValue] = useState(2);
	return (
		<NumberField
			aria-label="Seconds"
			min={0}
			max={6}
			step={0.5}
			value={value}
			onValueChange={(next) => {
				setValue(next);
				onChange?.(next);
			}}
			onValueCommit={onCommit}
		/>
	);
}

test("an emptied field goes back to its number instead of 0", async () => {
	const onChange = vi.fn();
	render(<Seconds onChange={onChange} />);
	const input = screen.getByLabelText<HTMLInputElement>("Seconds");
	await userEvent.clear(input);
	await userEvent.tab();
	expect(input.value).toBe("2");
	expect(onChange).not.toHaveBeenCalledWith(0);
});

test("a number past the range is only clamped once typing ends", async () => {
	const onChange = vi.fn();
	render(<Seconds onChange={onChange} />);
	const input = screen.getByLabelText<HTMLInputElement>("Seconds");
	await userEvent.clear(input);
	await userEvent.type(input, "45");
	expect(input.value).toBe("45");
	await userEvent.tab();
	expect(input.value).toBe("6");
	expect(onChange).toHaveBeenLastCalledWith(6);
});

test("commit reports the settled number once", async () => {
	const onCommit = vi.fn();
	render(<Seconds onCommit={onCommit} />);
	const input = screen.getByLabelText<HTMLInputElement>("Seconds");
	await userEvent.clear(input);
	await userEvent.type(input, "3.5{Enter}");
	expect(onCommit).toHaveBeenCalledTimes(1);
	expect(onCommit).toHaveBeenCalledWith(3.5);
});
