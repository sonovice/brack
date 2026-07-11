import { describe, expect, it } from "vitest";
import { createDefaultPatch, parsePatch, serializePatch, validateCable } from "./patch";

describe("Patch exchange format", () => {
  it("round-trips a versioned human-readable Patch", () => {
    const patch = createDefaultPatch();
    const decoded = parsePatch(serializePatch(patch));
    expect(decoded.patch).toEqual(patch);
    expect(decoded.diagnostics).toEqual([]);
  });

  it("migrates the unversioned prototype and preserves an unknown Module", () => {
    const result = parsePatch(JSON.stringify({
      name: "Old Patch",
      modules: [{ id: "future", type: "quantum-resonator", x: 20, y: 30, params: { flux: 0.8 } }],
      cables: [],
    }));
    expect(result.patch.schemaVersion).toBe(1);
    expect(result.patch.modules[0]).toMatchObject({ id: "future", type: "missing", missingType: "quantum-resonator" });
    expect(result.patch.modules[0].parameters.flux).toBe(0.8);
    expect(result.diagnostics[0]).toContain("quantum-resonator");
    const secondLoad = parsePatch(serializePatch(result.patch));
    expect(secondLoad.patch.modules[0]).toMatchObject({ type: "missing", missingType: "quantum-resonator" });
  });

  it("rejects a second Cable at an occupied input and an instantaneous cycle", () => {
    const patch = createDefaultPatch();
    expect(validateCable(patch, { id: "occupied", sourceModule: "keyboard", sourcePort: "pitch", targetModule: "oscillator", targetPort: "pitch" })).toContain("already connected");
    expect(validateCable(patch, { id: "cycle", sourceModule: "amplifier", sourcePort: "out", targetModule: "oscillator", targetPort: "fm" })).toContain("cycle");
  });
});
