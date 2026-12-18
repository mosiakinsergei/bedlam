import { describe, expect, it } from "vitest";
import { offerParts } from "./approved-offer";

const parts = (
	intro: string,
	top: string,
	middle: string,
	bottom: string,
	spins = "",
) => ({ intro, top, word: "", middle, bottom, spins });

describe("an approved welcome offer as the ad's parts", () => {
	it.each([
		[
			"Välkomstbonus Casino 100% upp till 2500 kr",
			parts("Välkomstbonus Casino", "100%", "upp till", "2500 kr"),
		],
		[
			"Velkomstbonus Casino 100% OP TILL 1.000 kr",
			parts("Velkomstbonus Casino", "100%", "OP TILL", "1.000 kr"),
		],
		[
			"110% UP TO $1,100 + 500 BONUS SPINS",
			parts("", "110%", "UP TO", "$1,100", "500 BONUS SPINS"),
		],
		[
			"BONO DE BIENVENIDA CASINO\n100% HASTA 300 €\n+ HASTA 50 TIRADAS GRATIS",
			parts(
				"BONO DE BIENVENIDA CASINO",
				"100%",
				"HASTA",
				"300 €",
				"HASTA 50 TIRADAS GRATIS",
			),
		],
		[
			"Bonus de bun Venit\n100% până la 6.000 RON + 500 ROTIRI GRATUITE",
			parts(
				"Bonus de bun Venit",
				"100%",
				"până la",
				"6.000 RON",
				"500 ROTIRI GRATUITE",
			),
		],
		[
			"Bonus de bun Venit\n100% până la 3.000 RON + 400 RG",
			parts("Bonus de bun Venit", "100%", "până la", "3.000 RON", "400 RG"),
		],
		[
			"330% Hasta $40,000 + 150 Giros Gratis",
			parts("", "330%", "Hasta", "$40,000", "150 Giros Gratis"),
		],
	])("%s", (text, expected) => {
		expect(offerParts(text)).toEqual(expected);
	});

	it("leads with the one amount when there is no percentage", () => {
		expect(
			offerParts(
				"Bonus de bun Venit\nPână la 16.000 RON și 600 de Rotiri FĂRĂ RULAJ",
			),
		).toEqual({
			intro: "Bonus de bun Venit Până la",
			top: "16.000 RON",
			word: "",
			middle: "",
			bottom: "",
			spins: "600 de Rotiri FĂRĂ RULAJ",
		});
	});

	it("leaves text without an amount to the AI", () => {
		expect(offerParts("NO WELCOME OFFER")).toBeNull();
		expect(offerParts("100% bonus")).toBeNull();
	});
});
