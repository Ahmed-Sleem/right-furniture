import assert from "node:assert/strict";
import test from "node:test";

import { assertP1DatabaseIsDisabled, P1_DATABASE_ACTIVATION } from "../src/database-boundary.js";

test("P1 declares future Hyperdrive/pg and Node/pg seams without activating a database", () => {
  assert.equal(P1_DATABASE_ACTIVATION, "disabled");
  assert.equal(assertP1DatabaseIsDisabled(), "disabled");
});
