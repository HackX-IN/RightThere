import { expect, it } from "vitest";
import { serverOrigin } from "../src/server-origin.ts";

it.each([
  ["bots.example.com", "https://bots.example.com"],
  [" https://bots.example.com:8443/ ", "https://bots.example.com:8443"],
  ["http://localhost:8786", "http://localhost:8786"],
  ["http://[::1]:8786", "http://[::1]:8786"],
])("accepts %j", (typed, origin) => {
  expect(serverOrigin(typed)).toBe(origin);
});

it.each([
  ["http://bots.example.com"],
  ["http://localhost.example.com"],
  ["http://192.168.1.5:8786"],
  ["https://user:word@bots.example.com"],
  ["https://bots.example.com/path"],
  ["https://bots.example.com/?key=1"],
  ["ftp://localhost"],
  ["javascript:alert(1)"],
  [""],
])("refuses %j", (typed) => {
  expect(serverOrigin(typed)).toBeNull();
});
