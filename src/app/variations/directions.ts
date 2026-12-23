export type Direction = {
  slug: "desert" | "pass" | "keys" | "os";
  name: string;
  concept: string;
  interaction: string;
  swatch: [string, string];
};

/** The four design directions on preview. Order is the order they are presented in. */
export const directions: Direction[] = [
  {
    slug: "desert",
    name: "Deep Desert",
    concept: "A cinematic WebGL desert at golden hour, with spice drifting in the light.",
    interaction: "Plant a thumper in the sand and a sandworm comes for it.",
    swatch: ["#d49a5f", "#ff7a1a"],
  },
  {
    slug: "pass",
    name: "Backstage Pass",
    concept: "A 3D ID badge on a lanyard, hanging over a bold poster layout.",
    interaction: "Grab the badge, swing it and flip it over.",
    swatch: ["#2a3cf0", "#ff6a1f"],
  },
  {
    slug: "keys",
    name: "Keys",
    concept: "A 3D mechanical keyboard in a studio light, with the portfolio driven from it.",
    interaction: "Type on your own keyboard and the keys press, click and search the work.",
    swatch: ["#dce6ee", "#ff5a2c"],
  },
  {
    slug: "os",
    name: "LumiOS",
    concept: "The portfolio as a phone operating system, built the way a mobile developer would.",
    interaction: "Unlock the phone, open each project as an app, swipe home.",
    swatch: ["#e2367a", "#ff8a3d"],
  },
];
