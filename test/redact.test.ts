import { test } from "node:test";
import assert from "node:assert/strict";
import { redact } from "../src/redact.ts";

const plain = (s: string, known = {}) => redact(s, known).split(" // ")[0];

test("tokens", () => {
  const gh = "ghp_" + "a1B2".repeat(9);
  assert.equal(plain(`x ${gh}`), "x %GH_TOKEN%");
});

test("usernames in paths", () => {
  assert.equal(plain("/home/max/a"), "/home/%USERNAME%/a");
  assert.equal(plain("C:\\Users\\max/a"), "C:\\Users\\%USERNAME%/a");
});

test("ip addresses", () => {
  assert.equal(plain("192.168.0.143"), "%PRIVATE_IP%");
  assert.equal(plain("127.0.0.1"), "%LOCALHOST_IP%");
  assert.equal(plain("IP:2a02:8388::1"), "IP:%IP%");
  assert.equal(plain("::ffff:10.0.0.1"), "::ffff:%PRIVATE_IP%");
});

test("harmless text stays", () => {
  const s = "8.8.8.8 1.1.1.1 1.39.1 12:34:56 std::string";
  assert.equal(redact(s), s);
});

test("secrets in other forms", () => {
  const leaks: [string, RegExp][] = [
    [String.raw`{\"password\":\"hunter22\",\"access_token\":\"abcdef\"}`, /hunter22|abcdef/],
    ["password: 'my pass word'", /pass word/],
    ["password=ab&cd,ef", /cd,ef/],
    ["Authorization: OAuth abcdef", /abcdef/],
    ["got Bearer abcdef", /abcdef/],
    ["eyAiYWxnIjoi" + "x".repeat(9) + "." + "y".repeat(12) + "." + "z".repeat(12), /yyy|zzz/],
    ["login FRLabcdefghijkl and OCabcdefghijkl", /abcdefgh/],
    ['{"username":"steamguy77"}', /steamguy77/],
  ];
  for (const [text, leak] of leaks) assert.doesNotMatch(redact(text), leak, text);
});

test("redacting twice changes nothing", () => {
  const once = redact(String.raw`{"token":"abc"} password=x Authorization: Bearer y C:\Users\max\a`);
  assert.equal(redact(once), once);
});
