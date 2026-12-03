import { describe, expect, it } from "vitest";
import { parsePinReference } from "../../../src/server/infrastructure/pinterest/url-parser.ts";

const ID = "100000000000000001";

describe("parsePinReference", () => {
  it.each([
    [`https://www.pinterest.com/pin/${ID}/`],
    [`https://www.pinterest.com/pin/${ID}`],
    [`http://www.pinterest.com/pin/${ID}/`],
    [`www.pinterest.com/pin/${ID}/`],
    [`pinterest.com/pin/${ID}/`],
    [`https://es.pinterest.com/pin/${ID}/`],
    [`https://uk.pinterest.com/pin/${ID}/`],
    [`https://www.pinterest.co.uk/pin/${ID}/`],
    [`https://www.pinterest.com.mx/pin/${ID}/`],
    [`https://www.pinterest.es/pin/${ID}/`],
    [`https://WWW.PINTEREST.COM/pin/${ID}/`],
    [`https://www.pinterest.com/pin/mountain-lake-wallpaper--${ID}/`],
    [`https://www.pinterest.com/pin/${ID}/?utm_source=share&mt=login#comments`],
    [`  https://www.pinterest.com/pin/${ID}/  `],
    [`Check out this Pin https://www.pinterest.com/pin/${ID}/ on Pinterest`],
    [ID],
  ])("reads the pin ID from %s", (input) => {
    expect(parsePinReference(input)).toEqual({ kind: "pin", id: ID });
  });

  it.each([
    ["https://pin.it/AbC123xyz", "https://pin.it/AbC123xyz"],
    ["pin.it/AbC123xyz", "https://pin.it/AbC123xyz"],
    ["http://pin.it/AbC123xyz/", "https://pin.it/AbC123xyz"],
    ["Look at this Pin! https://pin.it/5Xq9 via the app", "https://pin.it/5Xq9"],
  ])("recognises the short link in %s", (input, url) => {
    expect(parsePinReference(input)).toEqual({ kind: "short-link", url });
  });

  it.each([
    [""],
    ["   "],
    ["hello"],
    ["https://example.com/pin/123456/"],
    ["https://evilpinterest.com/pin/123456/"],
    ["https://pinterest.com.evil.io/pin/123456/"],
    ["https://www.pinterest.com/example_creator/wallpapers/"],
    ["https://www.pinterest.com/pin/not-a-number/"],
    ["https://www.pinterest.com:8443/pin/123456/"],
    ["https://user:pass@www.pinterest.com/pin/123456/"],
    ["https://pin.it/"],
    ["https://pin.it/a/b"],
    ["javascript:alert(1)"],
    ["12345"],
    [`https://www.pinterest.com/pin/${"9".repeat(26)}/`],
    [`https://www.pinterest.com/pin/${ID}/?q=${"a".repeat(2100)}`],
  ])("rejects %s", (input) => {
    expect(() => parsePinReference(input)).toThrow(expect.objectContaining({ code: "INVALID_URL" }));
  });
});
