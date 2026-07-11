export type WorkletCommand =
  | { type: "patch"; patch: string }
  | { type: "parameter"; module: string; parameter: string; value: number }
  | { type: "midi"; module: string; status: number; data1: number; data2: number }
  | { type: "mute"; muted: boolean };

export type WorkletEvent =
  | { type: "ready" }
  | { type: "meter"; peak: number; cpuLoad: number }
  | { type: "scope"; a: Float32Array; b: Float32Array }
  | { type: "error"; message: string };
