"use client";

import { useState, useMemo, useRef } from "react";
import { useEveAgent } from "eve/react";
import { toast } from "sonner";

import { InlineActions } from "@/components/inline-actions";
import { ApiKeyDialog, GATEWAY_API_KEY_STORAGE_KEY } from "@/components/chat/api-key-dialog";
import { resolveAuthHeaders, isAuthError } from "@/components/chat/gateway";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { createToolStream } from "@/lib/tool-stream";
import { buildCalendarContext } from "@/lib/calendar-context";
import { validDraft } from "@/lib/calendar-actions";
import type { CalendarEventInput } from "@/lib/event";
import { useEventStore } from "@/lib/event-store";

interface EventAssistProps {
  draft: CalendarEventInput;
  id: string | null;
  onSuggest: (value: CalendarEventInput) => void;
}

// Only a draft can be applied here. The editor owns the actual save.
export const EventAssist = ({ draft, id, onSuggest }: EventAssistProps) => {
  const [instruction, setInstruction] = useState("");
  const [keyOpen, setKeyOpen] = useState(false);
  const [apiKey, , removeKey] = useLocalStorage(GATEWAY_API_KEY_STORAGE_KEY, "");
  const stream = useMemo(() => createToolStream(), []);
  const original = useRef("");
  const agent = useEveAgent({
    headers: resolveAuthHeaders,
    onError: (error) => {
      if (isAuthError(error)) {
        removeKey();
        setKeyOpen(true);
      } else {
        toast.error(error.message);
      }
    },
    onEvent: (event) =>
      stream(event, (action) => {
        if (action.type !== "action.result" || action.data.status !== "completed") {
          return;
        }
        const { result } = action.data;
        if (result.isError || result.toolName !== "draft_event") {
          return;
        }
        const parsed = validDraft.safeParse(result.output);
        if (!parsed.success) {
          toast.error("Check the proposed event times.");
          return;
        }
        if (original.current !== JSON.stringify(draft)) {
          toast.error("Your draft changed. Try again to use the latest details.");
          return;
        }
        onSuggest(parsed.data);
      }),
  });
  const request = async (text: string) => {
    if (!apiKey && process.env.NODE_ENV !== "development") {
      setKeyOpen(true);
      return false;
    }
    original.current = JSON.stringify(draft);
    const context = buildCalendarContext(
      useEventStore.getState().events,
      new Date(draft.start),
      "week",
      id,
    );
    try {
      await agent.send(text, { clientContext: { ...context, draft } });
      return true;
    } catch {
      return false;
    }
  };
  return (
    <div className="-mx-3">
      <InlineActions
        label="Draft"
        placeholder="Fill in details or change the time…"
        prompts={[
          [
            "Write agenda",
            "Draft a concise agenda in the description. Preserve any existing details.",
          ],
          [
            "Find a gap",
            "Suggest the nearest available workday time for this event. Keep its duration.",
          ],
          ["Shorten", "Shorten this event by 15 minutes, keeping at least 15 minutes."],
        ]}
        busy={agent.status !== "idle"}
        draft={instruction}
        onDraftChange={setInstruction}
        onRun={request}
        onCancel={() => agent.cancel()}
        last={agent.messages.at(-1)}
      />
      <ApiKeyDialog open={keyOpen} onOpenChange={setKeyOpen} />
    </div>
  );
};
