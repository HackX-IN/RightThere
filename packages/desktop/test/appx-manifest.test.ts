import { expect, it } from "vitest";
import { appxManifest } from "../pack/appx-manifest.ts";

it("writes the Store identity safely and leaves the fourth version number to the Store", () => {
  const xml = appxManifest(
    { name: "1234Name.RightThere", publisher: "CN=ABC", publisherName: 'A & "B" <C>' },
    "1.2.3",
  );
  expect(xml).toContain('Name="1234Name.RightThere" Publisher="CN=ABC" Version="1.2.3.0"');
  expect(xml).toContain(
    "<PublisherDisplayName>A &#38; &#34;B&#34; &#60;C&#62;</PublisherDisplayName>",
  );
});
