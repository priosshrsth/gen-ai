import { expect, test } from "bun:test";

import { topicStems } from "./reports-charts.topic";

test("a topic keeps its own words, not the kind of number asked for", () => {
  expect(topicStems("invest in tree planting")).toEqual(["tree", "plant"]);
  expect(topicStems("show me money raised for oyster reefs")).toEqual(["oyster", "reef"]);
  expect(topicStems("how much was invested")).toEqual([]);
});
