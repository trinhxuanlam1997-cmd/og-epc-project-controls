import { describe, expect, it } from "vitest";
import { childText, elementToRecord, MAX_XML_DEPTH, parseXml } from "../p6/xml-parser";
import { P6ReadError } from "../p6/p6-types";

describe("XML parser", () => {
  it("reads elements, attributes, text, entities, CDATA; drops namespace prefixes", () => {
    const doc = parseXml(
      `<?xml version="1.0"?>\n<!-- c --><p:Root xmlns:p="urn:x" a="1 &amp; 2"><Name>A &lt;B&gt; &#65;&#x42;</Name><Note><![CDATA[<raw> & text]]></Note><Empty/></p:Root>`,
    );
    expect(doc.name).toBe("Root");
    expect(doc.attributes).toMatchObject({ a: "1 & 2" });
    expect(childText(doc, "Name")).toBe("A <B> AB");
    expect(childText(doc, "Note")).toBe("<raw> & text");
    expect(childText(doc, "Empty")).toBeNull();
    expect(elementToRecord(doc)).toMatchObject({ a: "1 & 2", Name: "A <B> AB", Empty: "" });
  });

  it("keeps repeated children as arrays in raw records", () => {
    const doc = parseXml("<R><W><S>1</S></W><W><S>2</S></W></R>");
    expect(elementToRecord(doc)).toEqual({ W: [{ S: "1" }, { S: "2" }] });
  });

  it("refuses DOCTYPE / entity declarations (no entity expansion)", () => {
    expect(() => parseXml('<!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>')).toThrow(/DOCTYPE/);
  });

  it("reports malformed documents with a line number", () => {
    expect(() => parseXml("<a>\n<b></a>")).toThrow(P6ReadError);
    expect(() => parseXml("<a>\n<b></a>")).toThrow(/line 2/);
    expect(() => parseXml("<a><b></b>")).toThrow(/not closed/);
    expect(() => parseXml("<a x=1></a>")).toThrow(/not quoted/);
    expect(() => parseXml("<a></a><b></b>")).toThrow(/more than one root/);
    expect(() => parseXml("")).toThrow(/no root/);
  });

  it("limits nesting depth", () => {
    const deep = "<a>".repeat(MAX_XML_DEPTH + 1) + "</a>".repeat(MAX_XML_DEPTH + 1);
    expect(() => parseXml(deep)).toThrow(/too deeply/);
  });
});
