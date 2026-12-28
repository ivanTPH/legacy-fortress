import test from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";
import { findIdentityDetails } from "../lib/documents/extraction/identityFinding.ts";

// Synthetic text only (ICAO specimen-style machine-readable lines with valid check digits).
const mrzPassport = `UNITED KINGDOM OF GREAT BRITAIN AND NORTHERN IRELAND
PASSPORT Type Code Passport No.
P GBR 120834476
Date of issue/Date de délivrance (7) Authority/Autorité (8)
31 JAN /JAN 23 HMPO
Date of expiry/Date d'expiration (9)
31 JAN /JAN 33
P<GBRSPECIMEN<<TEST<<<<<<<<<<<<<<<<<<<<<<<<
1208344767GBR9202036M3301317<<<<<<<<<<<<<<06`;

test("a passport is read from its machine-readable lines and checked", () => {
  const found = findIdentityDetails([{ page: 1, text: mrzPassport }]);
  assert.equal(found?.documentType, "passport");
  assert.equal(found?.documentNumber, "120834476");
  assert.equal(found?.country, "UK");
  assert.equal(found?.expiryDate, "2033-01-31");
  assert.equal(found?.issueDate, "2023-01-31");
  assert.equal(found?.checked, true);
});

test("OCR slips in the machine-readable lines are still checked", () => {
  const slipped = mrzPassport.replace("1208344767GBR9202036M3301317", "12O8344767GBR92O2036M33O1317");
  assert.equal(findIdentityDetails([{ page: 1, text: slipped }])?.expiryDate, "2033-01-31");
});

test("a typed passport summary and a driving licence are read from their labels", () => {
  const pdf = findIdentityDetails([{ page: 1, text: "Passport details (test record)\nPassport number 000331947\nDate of issue 02 June 2021\nExpiry date 02 June 2031\nNationality British citizen" }]);
  assert.deepEqual([pdf?.documentNumber, pdf?.issueDate, pdf?.expiryDate, pdf?.country, pdf?.checked], ["000331947", "2021-06-02", "2031-06-02", "UK", false]);
  const licence = findIdentityDetails([{ page: 1, text: "Photocard driving licence\nLicence number YARDL803148IV9TS\nValid from 11 September 2019\nValid to 10 September 2029" }]);
  assert.deepEqual([licence?.documentType, licence?.documentNumber, licence?.issueDate, licence?.expiryDate], ["driving_licence", "YARDL803148IV9TS", "2019-09-11", "2029-09-10"]);
  assert.equal(findIdentityDetails([{ page: 1, text: "A shopping list: milk, bread" }]), null);
});

test("the details go to the owner to confirm, never stored by the reader, and a late result is still shown", () => {
  const route = fs.readFileSync("app/api/documents/[documentId]/extract/route.ts", "utf8");
  assert.match(route, /findIdentityDetails\(read\.pages\)/);
  assert.doesNotMatch(route.slice(route.indexOf("findIdentityDetails(read.pages)")), /\.insert\(|\.update\(/);
  const ui = fs.readFileSync("components/documents/DocumentFindings.tsx", "utf8");
  assert.match(ui, /Yes, save these details/);
  assert.match(ui, /ending \$\{finding\.documentNumber\.slice\(-4\)\}/);
  assert.match(ui, /latestDocumentExtraction\(recordId\)/);
});
