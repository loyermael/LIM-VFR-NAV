import { describe, expect, it } from "vitest";
import { airfieldAt, menuDrifted } from "./tapHit";

const f = (id: string, icao: string, x: number, y: number) => ({ properties: { id, icao }, geometry: { type: "Point", coordinates: [x, y] } });
const same = ([x, y]: [number, number]) => ({ x, y });

describe("terrain touché", () => {
  const list = [f("a", "LFAA", 100, 100), f("b", "LFBB", 112, 100), f("c", "", 200, 200)];
  it("le plus proche, dans le rayon seulement", () => {
    expect(airfieldAt({ x: 108, y: 100 }, list, same, 9)?.id).toBe("b");
    expect(airfieldAt({ x: 103, y: 100 }, list, same, 9)?.id).toBe("a");
    expect(airfieldAt({ x: 100, y: 125 }, list, same, 9)).toBeNull();
  });
  it("un terrain pas encore affiché à ce zoom ne se touche pas", () => {
    expect(airfieldAt({ x: 200, y: 200 }, list, same, 8)).toBeNull();
    expect(airfieldAt({ x: 200, y: 200 }, list, same, 8.5)?.id).toBe("c");
    expect(airfieldAt({ x: 100, y: 100 }, list, same, 4)).toBeNull();
  });
  it("un frémissement ne ferme pas le menu, un vrai déplacement oui", () => {
    expect(menuDrifted({ x: 0, y: 0 }, { x: 12, y: 5 })).toBe(false);
    expect(menuDrifted({ x: 0, y: 0 }, { x: 50, y: 0 })).toBe(true);
  });
});
