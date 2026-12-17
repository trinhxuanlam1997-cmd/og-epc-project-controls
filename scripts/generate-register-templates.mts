/** Writes the "Site & register data" import template and SAMPLE file to public/templates. */
import { writeFileSync } from "node:fs";
import { buildRegisterWorkbook } from "../src/lib/exporters/register-template";
import { workbookToBuffer } from "../src/lib/exporters/excel-writer";
import { buildRegisterSampleRows } from "../src/lib/sample-data/register-sample";

const dir = new URL("../public/templates/", import.meta.url);
const blank = await workbookToBuffer(buildRegisterWorkbook());
const sample = await workbookToBuffer(buildRegisterWorkbook({ sample: buildRegisterSampleRows() }));
writeFileSync(new URL("OG_EPC_Site_Register_Template.xlsx", dir), blank);
writeFileSync(new URL("OG_EPC_Site_Register_Sample_Data.xlsx", dir), sample);
console.log(`Wrote OG_EPC_Site_Register_Template.xlsx (${blank.length} B) and OG_EPC_Site_Register_Sample_Data.xlsx (${sample.length} B) to public/templates`);
