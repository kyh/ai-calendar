import { defineTool } from "eve/tools";
import { actionSchema } from "../../src/lib/workspace-action";

export default defineTool({
  description:
    "navigate to a local date (YYYY-MM-DD) in month or week view. Use focusDate and view for the visible period, now for today.",
  inputSchema: actionSchema,
  outputSchema: actionSchema,
  execute: (input) => input,
  toModelOutput: () => ({
    type: "text",
    value: "Requested in the interface. Any approval is pending user review.",
  }),
});
