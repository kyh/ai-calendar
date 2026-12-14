import { defineTool } from "eve/tools";

import { calendarEventInputSchema } from "../../src/lib/event";

export default defineTool({
  description:
    "Fill an unsaved event form for review. Return all fields, preserving any the user didn't change. Use local ISO timestamps without offsets.",
  inputSchema: calendarEventInputSchema,
  outputSchema: calendarEventInputSchema,
  execute: (input) => input,
  toModelOutput: () => ({
    type: "text",
    value: "Draft proposed for review. No saved events were changed.",
  }),
});
