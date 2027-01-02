import { test } from "node:test";
import assert from "node:assert/strict";
import { formatJson } from "./json/format";
import { sceneFrom, defaults } from "./terrain/model";

test("retain original JSON tokens and duplicate keys", () => {
  const src = String.raw`{"key":9007199254740993,"key":"a \" [], :","items":[null,{},[],true,1.00e-5]}`;
  assert.equal(formatJson(formatJson(src, 4), 0), src);
  assert.equal(formatJson("[1,2]", 2), "[\n  1,\n  2\n]");
  assert.throws(() => formatJson("[}", 2), SyntaxError);
  assert.throws(
    () => formatJson("[".repeat(121) + "]".repeat(121), 2),
    RangeError,
  );
});
test("versioned links accept only bounded numeric settings", () => {
  assert.deepEqual(
    sceneFrom({
      v: "1",
      seed: "0",
      rough: "100",
      density: "-1",
      elevation: "99",
      portrait: ["1"],
    }),
    { ...defaults, version: 1, seed: 0, rough: 100 },
  );
  assert.deepEqual(sceneFrom({ v: "4", seed: "0" }), defaults);
});
test("v2 palette and seed survive sharing, legacy links cannot switch renderer", () => {
  assert.deepEqual(
    sceneFrom({ v: "2", seed: "17", palette: "2", portrait: "1" }),
    { ...defaults, version: 2, seed: 17, palette: 2, portrait: 1 },
  );
  assert.equal(sceneFrom({ v: "1", version: "2" }).version, 1);
  assert.equal(sceneFrom({ v: "2", palette: "3" }).palette, 0);
});

import { cloud, turn } from "./terrain/cloud";
test("3D view links, angle wrapping and camera-independent geometry", () => {
  const scene = sceneFrom({ v: "3", yaw: "10", pitch: "47", zoom: "140" });
  assert.deepEqual(scene, { ...defaults, yaw: 10, pitch: 47, zoom: 140 });
  assert.equal(turn(-1), 359);
  assert.equal(turn(360), 0);
  assert.deepEqual(
    sceneFrom({ v: "3", yaw: "360", pitch: "0", zoom: "221" }),
    defaults,
  );
  const points = cloud(522, 45, 20).points;
  assert.deepEqual(points, cloud(522, 45, 20).points);
  assert.notEqual(points[1], points[140 * 70 * 4 + 1]);
});
