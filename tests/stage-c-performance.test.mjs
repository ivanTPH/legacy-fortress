import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("stage C: rarely used parts load only when needed", () => {
  const records = read("components/records/UniversalRecordWorkspace.tsx");
  for (const part of ["RecordHistoryPanel", "DocumentFindings", "LinkedPeopleSection", "AddPhotoPrompt"]) {
    assert.match(records, new RegExp(`const ${part} = dynamic\\(\\(\\) => import\\(`), part);
    assert.doesNotMatch(records, new RegExp(`^import ${part} from`, "m"), `${part} is not in the first download`);
  }
  assert.match(read("components/records/workspace/PaymentsAndCards.tsx"), /const LogoPicker = dynamic\(\(\) => import\("\.\.\/\.\.\/ui\/LogoPicker"\)/);
  const home = read("app/(app)/dashboard/page.tsx");
  for (const part of ["VaultSearchResults", "SuggestionReviewDialog"]) assert.match(home, new RegExp(`const ${part} = dynamic\\(`), part);
});

test("stage C: Home starts queries that don't need the wallet straight away", () => {
  const home = read("app/(app)/dashboard/page.tsx");
  const independent = home.indexOf("const independent = Promise.all([");
  const wallet = home.indexOf("const wallet = await resolveWalletContextForRead(supabase, targetOwnerUserId);");
  assert.ok(independent > 0 && wallet > independent, "independent queries start before the wallet is awaited");
  assert.match(home.slice(independent, wallet), /fetchAttachments\(targetOwnerUserId\)/);
  assert.doesNotMatch(home, /const attachmentsRes = await fetchAttachments/);
});

test("stage C: the two largest screens stay split", () => {
  const lines = (path) => read(path).split("\n").length;
  assert.ok(lines("components/records/UniversalRecordWorkspace.tsx") < 6500);
  assert.ok(lines("app/(app)/dashboard/page.tsx") < 2600);
  for (const part of ["types.ts", "fields.tsx", "formConfig.ts", "drafts.ts", "FinanceFields.tsx", "PaymentsAndCards.tsx"]) read(`components/records/workspace/${part}`);
  for (const part of ["dashboardTypes.ts", "dashboardContacts.ts", "dashboardReadiness.ts", "dashboardDiscovery.ts", "dashboardStyles.ts"]) read(`app/(app)/components/dashboard/${part}`);
});
