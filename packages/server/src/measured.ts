import { z } from "zod";
// Imported and not read, so that it is inside the one file that the installed app runs.
import saved from "./measured.json" with { type: "json" };

/** What `pnpm conformance --save` found out about one model. */
const measurement = z.object({
  engine: z.string(),
  model: z.string(),
  label: z.string(),
  effort: z.string().optional(),
  date: z.string(),
  app: z.string(),
  tasks: z.record(z.string(), z.object({ passed: z.number(), runs: z.number() })),
  calls: z.number(),
  wrongTool: z.number(),
  wrongInput: z.number(),
  stalls: z.number(),
  steps: z.number(),
  readyMs: z.number().optional(),
  toolMs: z.number().optional(),
  firstMs: z.number().optional(),
  totalMs: z.number().optional(),
});
export type Measurement = z.infer<typeof measurement>;

export const readMeasured = (): Measurement[] => z.array(measurement).parse(saved);

/** Below this the menu warns. A choice of ours, to be looked at again with real numbers. */
const GOOD_SHARE = 0.7;

export interface ToolNote {
  text: string;
  warns: boolean;
  /** Its steps in a window are chosen from pictures that a tool gives back, one after the other. */
  fitsScreen: boolean;
  /** A model may see what is attached and still not see what a tool gives back. */
  seesToolImages: boolean;
}

/**
 * What the model menu says about a model and tools. The label has to match too: "haiku" is another
 * model once a newer one takes its name.
 */
export function toolNote(
  all: Measurement[],
  engine: string,
  model: { id: string; label: string },
): ToolNote {
  const one = all.find((known) => known.engine === engine && known.model === model.id);
  const tasks = Object.values(one?.tasks ?? {});
  const runs = tasks.reduce((sum, task) => sum + task.runs, 0);
  if (!one || one.label !== model.label || runs === 0) {
    const nothing = { warns: false, fitsScreen: true, seesToolImages: true };
    return { text: "Not measured with tools yet", ...nothing };
  }
  const passed = tasks.reduce((sum, task) => sum + task.passed, 0);
  const warns = passed / runs < GOOD_SHARE;
  const image = one.tasks.image;
  const seesToolImages = !image || image.runs === 0 || image.passed / image.runs >= GOOD_SHARE;
  const result = `passed ${passed} of ${runs} tool tests on ${one.date}`;
  return {
    text: `${warns ? `Unreliable with tools: ${result}` : `With tools: ${result}`}${seesToolImages ? "" : ". It does not see images from tools, so it cannot use the screen"}`,
    ...{ warns, seesToolImages, fitsScreen: seesToolImages && !warns },
  };
}
