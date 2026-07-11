import { describe, expect, it } from "vitest";
import { createDefaultPatch } from "./patch";
import { History } from "./history";

describe("Patch history", () => {
  it("undoes and redoes structural and parameter changes", () => {
    const history = new History(createDefaultPatch());
    history.commit((patch) => ({ ...patch, name: "Acid Study" }));
    history.commit((patch) => ({ ...patch, modules: patch.modules.map((module) => module.id === "oscillator" ? { ...module, parameters: { ...module.parameters, frequency: 220 } } : module) }));
    expect(history.current.modules.find((module) => module.id === "oscillator")?.parameters.frequency).toBe(220);
    history.undo();
    expect(history.current.name).toBe("Acid Study");
    expect(history.current.modules.find((module) => module.id === "oscillator")?.parameters.frequency).toBeCloseTo(261.626, 3);
    history.undo();
    expect(history.current.name).toBe("New Patch");
    history.redo();
    history.redo();
    expect(history.current.modules.find((module) => module.id === "oscillator")?.parameters.frequency).toBe(220);
  });

  it("clears redo history after a divergent edit", () => {
    const history = new History(createDefaultPatch());
    history.commit((patch) => ({ ...patch, name: "First" }));
    history.undo();
    history.commit((patch) => ({ ...patch, name: "Second" }));
    expect(history.canRedo).toBe(false);
  });
});
