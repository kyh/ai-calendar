import { defineTool } from "eve/tools";

import { viewActionSchema } from "../../src/lib/workspace-action";

export default defineTool({
  description:
    "Open an existing event in the form by id, select an event for follow-up (null clears selection), jump to today, or set the interface theme.",
  inputSchema: viewActionSchema,
  outputSchema: viewActionSchema,
  execute: (input) => input,
});
