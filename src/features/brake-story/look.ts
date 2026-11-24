export type StoryLook = {
  light: "night" | "day";
  glowColor: string;
  glowStrength: number;
  // How much the rotor's base colour and reflections darken at full heat.
  glowDarken?: number;
  highlightColor: string;
  highlightStrength?: number;
  highlightParts?: string[];
  exposure?: number;
  envFile?: string;
  envIntensity?: number;
  envRotation?: number;
  keyLight?: number;
  // Fill card that the machined rotor face reflects.
  bounce?: number;
  // Spring smooth time in seconds for parts and camera.
  smoothing?: number;
  drift?: number;
  // Extra camera distance on portrait canvases; the fit already keeps parts in frame.
  portraitPull?: number;
};

export const neutralLook: StoryLook = {
  light: "day",
  glowColor: "#ff5a14",
  glowStrength: 1.8,
  highlightColor: "#ffb020",
  exposure: 1,
  envIntensity: 1,
  keyLight: 1.4,
};
