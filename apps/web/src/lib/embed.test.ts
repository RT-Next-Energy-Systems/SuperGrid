// KB-50：嵌入網址的白名單與轉換。
import { describe, expect, it } from "vitest";
import { embedSrc } from "./embed";

const hosts = ["youtube.com", "youtu.be", "vimeo.com", "figma.com", "docs.google.com"];

describe("embedSrc", () => {
  it("converts YouTube and Vimeo links to their embed URLs", () => {
    expect(embedSrc("https://www.youtube.com/watch?v=dQw4w9WgXcQ", hosts)).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(embedSrc("https://youtu.be/dQw4w9WgXcQ?t=3", hosts)).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(embedSrc("https://www.youtube.com/shorts/abcDEF12345", hosts)).toBe("https://www.youtube-nocookie.com/embed/abcDEF12345");
    expect(embedSrc("https://vimeo.com/123456789", hosts)).toBe("https://player.vimeo.com/video/123456789");
  });

  it("wraps Figma files and passes other allowed https hosts through", () => {
    expect(embedSrc("https://www.figma.com/file/abc/Name", hosts)).toBe("https://www.figma.com/embed?embed_host=supergrid&url=" + encodeURIComponent("https://www.figma.com/file/abc/Name"));
    expect(embedSrc("https://docs.google.com/document/d/abc/preview", hosts)).toBe("https://docs.google.com/document/d/abc/preview");
  });

  it("refuses hosts that are not on the list, including look-alikes", () => {
    for (const bad of ["https://evil.example/x", "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ", "https://notyoutube.com/watch?v=dQw4w9WgXcQ", "https://evilvimeo.com/123"]) {
      expect(embedSrc(bad, hosts)).toBeNull();
    }
  });

  it("refuses anything but https, and credentials", () => {
    for (const bad of ["http://www.youtube.com/watch?v=dQw4w9WgXcQ", "javascript:alert(1)", "data:text/html,x", "https://user:pw@vimeo.com/123", "//vimeo.com/123", "", "not a url"]) {
      expect(embedSrc(bad, hosts)).toBeNull();
    }
  });

  it("refuses malformed IDs instead of building a URL from them", () => {
    expect(embedSrc("https://www.youtube.com/watch?v=../../evil", hosts)).toBeNull();
    expect(embedSrc("https://www.youtube.com/watch", hosts)).toBeNull();
    expect(embedSrc("https://vimeo.com/abc", hosts)).toBeNull();
  });

  it("allows subdomains of an allowed host", () => {
    expect(embedSrc("https://m.youtube.com/watch?v=dQw4w9WgXcQ", hosts)).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });
});
