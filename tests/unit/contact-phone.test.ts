import test from "node:test";
import assert from "node:assert/strict";
import {
  contactPhone,
  phoneParts,
  validContactPhone,
} from "../../src/shared/contact-phone.ts";

test("Emergency contact numbers use the selected country's numbering plan", () => {
  assert.equal(contactPhone("98765 43210", "IN"), "+919876543210");
  assert.equal(contactPhone("011 2345 6789", "IN"), "+911123456789");
  assert.equal(contactPhone("(202) 555-0129", "US"), "+12025550129");
  assert.equal(contactPhone("020 7946 0018", "GB"), "+442079460018");
  assert.equal(contactPhone("+12025550129", "IN"), undefined);
  for (const input of [
    "",
    "9999",
    "987654321",
    "98765432101",
    "0000000000",
    "9876543210x3",
    "1111111111",
  ]) {
    assert.equal(contactPhone(input, "IN"), undefined, input);
  }
});
test("Stored phone numbers round-trip without adding a second prefix", () => {
  for (const phone of ["+919876543210", "+12025550129", "+442079460018"]) {
    const { country, digits } = phoneParts(phone);
    assert.equal(contactPhone(digits, country), phone);
  }
  assert.equal(phoneParts("").country, "IN");
  for (const phone of [
    "+9109876543210",
    "+91987654321",
    "+99912345678",
    "9876543210",
  ])
    assert.equal(validContactPhone(phone), false);
});
