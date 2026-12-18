import { parseAllowedUrl } from "#/features/projects/links";

/**
 * Official provider and studio websites a game's "provider page" link may
 * point to (with or without `www.`). Opened as a plain external link, never
 * embedded or fetched. Add a host here when a new provider's site is needed.
 */
export const PROVIDER_SITE_HOSTS = [
	"amusnet.com",
	"areavegasgames.com",
	"bigtimegaming.com",
	"blueprintgaming.com",
	"bragg.group",
	"bullsharkgames.io",
	"crazytoothstudio.com",
	"egt-digital.com",
	"elk-studios.com",
	"everi.com",
	"fortune-factory-studios.com",
	"game-burger.net",
	"games.evolution.com",
	"gaming.lnw.com",
	"hacksawgaming.com",
	"igaming.lnw.com",
	"inseinc.com",
	"interactive.playags.com",
	"justforthewin.com",
	"kalambagames.com",
	"mga.games",
	"naileditgames.com",
	"netent.com",
	"octoplay.com",
	"pateplay.com",
	"pearfiction.com",
	"playngo.com",
	"playtechone.com",
	"pragmaticplay.com",
	"pushgaming.com",
	"redrakegaming.com",
	"relax-gaming.com",
	"spribe.co",
	"wazdan.com",
	"whitehatstudios.com",
] as const;

const hosts = PROVIDER_SITE_HOSTS.flatMap((h) => [h, `www.${h}`]);

export const parseProviderUrl = (raw: string) => parseAllowedUrl(raw, hosts);
