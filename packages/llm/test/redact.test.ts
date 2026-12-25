import { expect, it } from "vitest";
import { asObject, parseObject, withoutEmails } from "../src/parse.ts";
import { EmailRedactor, REDACTED_EMAIL, withoutAccount } from "../src/redact.ts";

const EMAIL = "Sam.Doe@example.com";

it("removes the address however the stream is cut", () => {
  const text = `Write to sam.doe@example.com or SAM.DOE (at) example.com. Not sam@other.org.`;
  const expected = `Write to ${REDACTED_EMAIL} or ${REDACTED_EMAIL}. Not sam@other.org.`;
  for (let size = 1; size <= text.length; size++) {
    const redactor = new EmailRedactor(EMAIL);
    let output = "";
    for (let at = 0; at < text.length; at += size)
      output += redactor.push(text.slice(at, at + size));
    expect(output + redactor.end()).toBe(expected);
  }
});

it("gives back what only looked like the start of the address", () => {
  const redactor = new EmailRedactor(EMAIL);
  expect(redactor.push("Ask sam.doe")).toBe("Ask ");
  expect(redactor.push(" about it")).toBe("sam.doe about it");
  expect(redactor.push("sam.doe@exam") + redactor.end()).toBe("sam.doe@exam");
});

it("takes the account's address out of a tool call, unless the chat already has it", () => {
  const redactor = new EmailRedactor(EMAIL);
  const input = { to: [EMAIL.toLowerCase()], body: "Hi" };
  expect(withoutAccount(input, redactor, { system: "", prompt: "Mail me" })).toEqual({
    to: [REDACTED_EMAIL],
    body: "Hi",
  });
  const chat = { system: "", prompt: `Mail ${EMAIL}` };
  expect(withoutAccount(input, redactor, chat)).toEqual(input);
  expect(withoutAccount(undefined, redactor, chat)).toBeUndefined();
});

it("reads only objects from what a program prints", () => {
  expect(parseObject('{"a":1}')).toEqual({ a: 1 });
  for (const text of ["", "{", "[1]", "null", '"a"']) expect(parseObject(text)).toBeUndefined();
  expect(asObject([])).toBeUndefined();
  expect(withoutEmails("Signed in as <a.b@c.de>, sorry")).toBe(
    `Signed in as <${REDACTED_EMAIL}>, sorry`,
  );
});
