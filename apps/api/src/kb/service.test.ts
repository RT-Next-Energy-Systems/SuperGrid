import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { extractFromDoc, replaceContent } from "./service.js";

function docWith(build: (fragment: Y.XmlFragment) => void) {
  const doc = new Y.Doc();
  build(doc.getXmlFragment("default"));
  return doc;
}

function paragraph(text: string) {
  const p = new Y.XmlElement("paragraph");
  p.insert(0, [new Y.XmlText(text)]);
  return p;
}

const PAGE = "11111111-2222-4333-8444-555555555555";

describe("extractFromDoc", () => {
  it("returns plain text for search and the referenced page ids (KB-8)", () => {
    const doc = docWith((f) => {
      const mention = new Y.XmlElement("pageMention");
      mention.setAttribute("pageId", PAGE);
      const p = paragraph("見 ");
      p.insert(1, [mention]);
      f.insert(0, [paragraph("電源設計 <注意>"), p]);
    });
    const { text, links } = extractFromDoc(doc);
    expect(text).toContain("電源設計 <注意>");
    expect(links).toEqual([PAGE]);
  });
});

describe("replaceContent (KB-10 restore)", () => {
  it("replaces the content with the snapshot as a new change", () => {
    const old = docWith((f) => f.insert(0, [paragraph("v1")]));
    const snapshot = Y.encodeStateAsUpdate(old);
    const live = new Y.Doc();
    Y.applyUpdate(live, snapshot);
    live.getXmlFragment("default").insert(1, [paragraph("v2")]);

    // 另一位協作者的副本，之後同步。
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(live));

    replaceContent(live, snapshot);
    expect(extractFromDoc(live).text).toBe("v1");

    Y.applyUpdate(peer, Y.encodeStateAsUpdate(live));
    expect(extractFromDoc(peer).text).toBe("v1");
  });
});
