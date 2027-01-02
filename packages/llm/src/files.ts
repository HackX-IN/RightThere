import type Anthropic from "@anthropic-ai/sdk";
import { type Attachment, type EngineRequest, PDF_TYPE } from "./engine.ts";

const MAX_TITLE_CHARS = 200;

export const base64 = ({ data }: Pick<Attachment, "data">): string =>
  Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("base64");

export const dataUrl = (file: Pick<Attachment, "type" | "data">): string =>
  `data:${file.type};base64,${base64(file)}`;

/** Files as Claude takes them. They come before the text, which is where it reads them best. */
export function claudeContent(files: Attachment[], prompt: string): Anthropic.ContentBlockParam[] {
  return [
    ...files.map((file): Anthropic.ContentBlockParam => {
      const { name, type } = file;
      const data = base64(file);
      if (type !== PDF_TYPE) {
        return { type: "image", source: { type: "base64", media_type: type, data } };
      }
      return {
        type: "document",
        source: { type: "base64", media_type: type, data },
        ...(name && { title: name.slice(0, MAX_TITLE_CHARS) }),
      };
    }),
    { type: "text", text: prompt },
  ];
}

/** The same for a provider with OpenAI's chat completions API. */
export function openAiContent({ files, prompt }: EngineRequest): string | object[] {
  if (!files?.length) return prompt;
  return [
    ...files.map((file) => {
      const url = dataUrl(file);
      return file.type === PDF_TYPE
        ? { type: "file", file: { filename: file.name || "file.pdf", file_data: url } }
        : { type: "image_url", image_url: { url } };
    }),
    { type: "text", text: prompt },
  ];
}
