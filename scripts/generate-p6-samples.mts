/** Writes the SAMPLE DATA Primavera P6 files (XER + XML). Run: npm run p6:samples */
import { writeFileSync } from "node:fs";
import { buildP6SampleXer, buildP6SampleXml } from "@/lib/sample-data/p6-sample";

const xer = buildP6SampleXer();
const xml = buildP6SampleXml();
for (const dir of ["../samples/p6/", "../public/templates/"]) {
  writeFileSync(new URL(`${dir}OG_EPC_P6_Sample.xer`, import.meta.url), xer, "utf8");
  writeFileSync(new URL(`${dir}OG_EPC_P6_Sample.xml`, import.meta.url), xml, "utf8");
}
console.log(`Wrote OG_EPC_P6_Sample.xer (${xer.length} B) and OG_EPC_P6_Sample.xml (${xml.length} B) to samples/p6 and public/templates`);
