import { test } from "node:test";
import assert from "node:assert/strict";
import { manualAddressFlags } from "../src/engine/manualAddressFlags";

test("flags each address entered by hand, with the employee's note", () => {
  const flags = manualAddressFlags({
    homeAddress: "RR 2 Site 5 Comp 10, Fort St. John, BC",
    homeAddressManualEntry: true,
    homeAddressManualNote: "Rural property, no civic number",
    route: [
      { type: "home", location: "" },
      {
        type: "non-worksafebc",
        location: "Logging block 4",
        manualEntry: true,
        manualNote: "km 23 on the Sukunka forest service road",
      },
      { type: "non-worksafebc", location: "10362 King George Blvd, Surrey, BC", placeId: "ChIJ-x" },
    ],
  });

  assert.deepEqual(
    flags.map((f) => f.type),
    ["manual_address", "manual_address"]
  );
  assert.match(flags[0].message, /^Home address: "RR 2 Site 5 Comp 10, Fort St\. John, BC" was entered by hand/);
  assert.match(flags[0].message, /Employee's note: Rural property, no civic number$/);
  assert.match(flags[1].message, /^Stop 1: "Logging block 4"/);
  assert.match(flags[1].message, /Sukunka forest service road$/);
});

test("picked addresses, offices, and empty fields aren't flagged", () => {
  assert.deepEqual(
    manualAddressFlags({
      homeAddress: "8008 Jadetree Ct, Vancouver, BC",
      homeAddressPlaceId: "ChIJ-home",
      route: [
        { type: "non-assigned-office", location: "burnaby", manualEntry: true },
        { type: "terminal", location: "", manualEntry: true },
        { type: "non-worksafebc", location: "Tsawwassen", placeId: "ChIJ-t" },
      ],
    }),
    []
  );
  assert.deepEqual(manualAddressFlags({}), []);
  assert.deepEqual(manualAddressFlags({ route: "not a list" }), []);
});

test("a manual entry without a note still gets flagged", () => {
  const [flag] = manualAddressFlags({
    route: [{ type: "terminal", location: "Fort Nelson airstrip", manualEntry: true }],
  });
  assert.match(flag.message, /Please check this address\.$/);
});
