import { describe, expect, it } from "vitest";
import { formatDistance } from "../src/lib/format.ts";
import { DETOUR_FACTOR } from "../src/lib/mission.ts";
import { acceptShelters, poiFallback, shelterFiles } from "../src/lib/policy.ts";
import type { ShelterCollection } from "../src/lib/shelters.ts";
import { countPassed, distanceScale, isPassed, nextIndex, positionLabel } from "../src/lib/walk.ts";

describe("distanceScale（画面の道のりの倍率）", () => {
  it("徒歩ルートはそのまま、直線は仮の係数", () => {
    expect(distanceScale(true)).toBe(1);
    expect(distanceScale(false)).toBe(DETOUR_FACTOR);
  });
});

describe("通過の判定", () => {
  it("歩き出す前（0 m）は、出発地のそば（0 m）のチェックポイントも通過扱いにしない", () => {
    expect(isPassed(0, 0)).toBe(false);
    expect(isPassed(0, 10)).toBe(true);
    expect(isPassed(500, 499)).toBe(false);
    expect(isPassed(500, 500)).toBe(true);
  });
  it("通過した数と次の番号", () => {
    const at = [0, 1200, 2500];
    expect(countPassed(at, 0)).toBe(0);
    expect(nextIndex(at, 0)).toBe(0);
    expect(countPassed(at, 1300)).toBe(2);
    expect(nextIndex(at, 1300)).toBe(2);
    expect(nextIndex(at, 9999)).toBe(-1);
  });
  it("経路の端に投影されたものは「出発地のそば」「目的地のそば」と書く", () => {
    expect(positionLabel(0, 5000, 1.2, formatDistance)).toBe("出発地のそば");
    expect(positionLabel(5000, 5000, 1.2, formatDistance)).toBe("目的地のそば");
    expect(positionLabel(1000, 5000, 1.2, formatDistance)).toBe("出発から 1.2 km");
  });
});

describe("失敗したときの戻り先（架空のサンプルはデモだけ）", () => {
  const collection = (source: "gsi" | "sample"): ShelterCollection => ({
    type: "FeatureCollection",
    meta: { source, region: "", generatedAt: "", municipalities: [], attribution: "" },
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [139.7, 35.69] },
        properties: { id: "", name: "A", address: "", kinds: ["emergency"], hazards: [], remarks: [], accept: "" },
      },
    ],
  });
  it("本番は本物のデータだけを読み、サンプルには切り替えない", () => {
    expect(shelterFiles(false)).toEqual(["shelters.geojson"]);
    expect(acceptShelters(collection("gsi"), false)).toBe(true);
    expect(acceptShelters(collection("sample"), false)).toBe(false);
    expect(acceptShelters(null, false)).toBe(false);
    expect(acceptShelters({ ...collection("gsi"), features: [] }, false)).toBe(false);
    expect(poiFallback(false)).toBe("error");
  });
  it("デモではサンプルも使う", () => {
    expect(shelterFiles(true)).toEqual(["shelters.geojson", "shelters-sample.geojson"]);
    expect(acceptShelters(collection("sample"), true)).toBe(true);
    expect(poiFallback(true)).toBe("sample");
  });
});
