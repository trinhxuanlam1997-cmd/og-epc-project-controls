/**
 * Minimal, safe XML parser for P6 exports (pure, no dependencies).
 * Supports elements, attributes, text, CDATA, comments and processing instructions. DOCTYPE /
 * entity declarations are refused (no entity expansion: protects against "billion laughs" and
 * external entities). Namespace prefixes are dropped from element names.
 */
import { P6ReadError } from "./p6-types";

export interface XmlElement {
  name: string;
  attributes: Record<string, string>;
  children: XmlElement[];
  text: string;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

const localName = (n: string) => {
  const i = n.indexOf(":");
  return i >= 0 ? n.slice(i + 1) : n;
};

export const MAX_XML_DEPTH = 64;

export function parseXml(text: string): XmlElement {
  let i = 0;
  const len = text.length;
  const root: XmlElement = { name: "#document", attributes: {}, children: [], text: "" };
  const stack: XmlElement[] = [root];
  const fail = (msg: string): never => {
    const line = text.slice(0, i).split("\n").length;
    throw new P6ReadError(`XML line ${line}: ${msg}`);
  };

  while (i < len) {
    const lt = text.indexOf("<", i);
    const top = stack[stack.length - 1]!;
    if (lt < 0) {
      if (text.slice(i).trim()) top.text += decodeEntities(text.slice(i));
      break;
    }
    if (lt > i) {
      const t = text.slice(i, lt);
      if (stack.length > 1) top.text += decodeEntities(t);
      else if (t.trim()) fail("text outside the root element.");
    }
    i = lt;
    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end < 0) fail("unterminated comment.");
      i = end + 3;
    } else if (text.startsWith("<![CDATA[", i)) {
      const end = text.indexOf("]]>", i + 9);
      if (end < 0) fail("unterminated CDATA section.");
      top.text += text.slice(i + 9, end);
      i = end + 3;
    } else if (text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i + 2);
      if (end < 0) fail("unterminated processing instruction.");
      i = end + 2;
    } else if (text.startsWith("<!", i)) {
      fail("DOCTYPE / entity declarations are not allowed.");
    } else if (text.startsWith("</", i)) {
      const end = text.indexOf(">", i);
      if (end < 0) fail("unterminated closing tag.");
      const name = localName(text.slice(i + 2, end).trim());
      if (stack.length <= 1 || top.name !== name) fail(`unexpected closing tag </${name}>.`);
      stack.pop();
      i = end + 1;
    } else {
      // Start tag: name, attributes, optional self-closing slash.
      let j = i + 1;
      while (j < len && !/[\s/>]/.test(text[j]!)) j++;
      const name = localName(text.slice(i + 1, j));
      if (!name) fail("empty element name.");
      const attributes: Record<string, string> = {};
      for (;;) {
        while (j < len && /\s/.test(text[j]!)) j++;
        if (j >= len) fail("unterminated start tag.");
        if (text[j] === ">" || (text[j] === "/" && text[j + 1] === ">")) break;
        let k = j;
        while (k < len && !/[\s=/>]/.test(text[k]!)) k++;
        const attr = text.slice(j, k);
        while (k < len && /\s/.test(text[k]!)) k++;
        if (text[k] !== "=") fail(`attribute ${attr} without value.`);
        k++;
        while (k < len && /\s/.test(text[k]!)) k++;
        const q = text[k];
        if (q !== '"' && q !== "'") fail(`attribute ${attr} value is not quoted.`);
        const end = text.indexOf(q!, k + 1);
        if (end < 0) fail("unterminated attribute value.");
        attributes[localName(attr)] = decodeEntities(text.slice(k + 1, end));
        j = end + 1;
      }
      const el: XmlElement = { name, attributes, children: [], text: "" };
      if (stack.length === 1 && root.children.length > 0) fail("more than one root element.");
      top.children.push(el);
      if (text[j] === "/") {
        i = j + 2;
      } else {
        stack.push(el);
        if (stack.length > MAX_XML_DEPTH) fail("elements are nested too deeply.");
        i = j + 1;
      }
    }
  }
  if (stack.length > 1) fail(`element <${stack[stack.length - 1]!.name}> is not closed.`);
  const doc = root.children[0];
  if (!doc) throw new P6ReadError("The XML file has no root element.");
  return doc;
}

/** Text of the first child element with this name (trimmed), or null. */
export function childText(el: XmlElement, name: string): string | null {
  const c = el.children.find((x) => x.name === name);
  if (!c) return null;
  const t = c.text.trim();
  return t === "" ? null : t;
}

export function childrenNamed(el: XmlElement, name: string): XmlElement[] {
  return el.children.filter((x) => x.name === name);
}

/** Flattens an element for raw storage: simple children as text, repeated / nested ones as objects. */
export function elementToRecord(el: XmlElement): Record<string, unknown> {
  const out: Record<string, unknown> = { ...el.attributes };
  for (const c of el.children) {
    const value: unknown = c.children.length === 0 ? c.text.trim() : elementToRecord(c);
    if (c.name in out) {
      const prev = out[c.name];
      out[c.name] = Array.isArray(prev) ? [...prev, value] : [prev, value];
    } else {
      out[c.name] = value;
    }
  }
  return out;
}
