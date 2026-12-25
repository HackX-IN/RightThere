import { expect, it } from "vitest";
import { topicOf } from "../src/chat.ts";
import { linksIn } from "../src/thread-about.ts";

it("lists each page that a bot pointed to once, by its name", () => {
  expect(
    linksIn([
      "See [**Rail** news](https://example.com/rail) and https://www.example.org/x.",
      "Again https://example.com/rail and [mail](mailto:a@example.com) and [Connect](#connect-gmail)",
    ]),
  ).toEqual([
    { url: "https://example.com/rail", title: "Rail news" },
    { url: "https://www.example.org/x", title: "example.org" },
  ]);
});

it("names a chat by the first sentence that says something", () => {
  expect(topicOf("Hi Pip! Plan a trip to Rome. We are four.")).toBe("Plan a trip to Rome");
  expect(topicOf("hello")).toBe("");
  const long = topicOf("Compare the three cheapest night trains from Berlin to Vienna next week");
  expect(long.length).toBeLessThanOrEqual(49);
  expect(long.endsWith("…")).toBe(true);
});
