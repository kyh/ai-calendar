import { calendarEventInputSchema } from "@/lib/event";
import type { CalendarEvent, CalendarEventInput } from "@/lib/event";
import {
  createEventPayloadSchema,
  deleteEventPayloadSchema,
  updateEventPayloadSchema,
} from "@/lib/assistant-schemas";
import { actionSchema, viewActionSchema } from "@/lib/workspace-action";
import type { MessageStreamEvent } from "@/lib/tool-stream";

export interface CalendarControls {
  navigate: (date: Date, view: "month" | "week") => void;
  today: () => void;
  theme: (name: string) => void;
  select: (id: string | null) => void;
  open: (event: CalendarEvent) => void;
  draft: (event: CalendarEventInput) => void;
}

export interface CalendarBridge extends CalendarControls {
  getEvents: () => readonly CalendarEvent[];
  save: (event: CalendarEvent) => void;
  reviewDelete: (event: CalendarEvent) => void;
  error: (message: string) => void;
}

export const validDraft = calendarEventInputSchema.refine(
  (event) => Date.parse(event.end) >= Date.parse(event.start),
);

type Result = Extract<MessageStreamEvent, { type: "action.result" }>["data"]["result"];

const applyView = (result: Result, bridge: CalendarBridge) => {
  const parsed = viewActionSchema.safeParse(result.output);
  if (!parsed.success) {
    return;
  }
  const { command } = parsed.data;
  switch (command.action) {
    case "theme": {
      bridge.theme(command.theme);
      break;
    }
    case "today": {
      bridge.today();
      break;
    }
    case "open": {
      const target = bridge.getEvents().find((item) => item.id === command.id);
      if (target) {
        bridge.open(target);
      }
      break;
    }
    case "select": {
      if (command.id === null || bridge.getEvents().some((item) => item.id === command.id)) {
        bridge.select(command.id);
      }
      break;
    }
    default: {
      break;
    }
  }
};

// Keep references to the actual events at submission. Unrelated edits can proceed,
// but an older answer must not overwrite a newer local change.
export const calendarTurn = (snapshot: readonly CalendarEvent[]) => {
  const expected = new Map(snapshot.map((item) => [item.id, item]));
  const change = (result: Result, bridge: CalendarBridge) => {
    const update =
      result.toolName === "update_event"
        ? updateEventPayloadSchema.safeParse(result.output).data
        : undefined;
    const id =
      update?.id ??
      (result.toolName === "delete_event"
        ? deleteEventPayloadSchema.safeParse(result.output).data?.id
        : undefined);
    if (!id) {
      return;
    }
    const current = bridge.getEvents().find((item) => item.id === id);
    if (!current || current !== expected.get(id)) {
      bridge.error("This event changed or is no longer available. Try again.");
      return;
    }
    if (!update) {
      bridge.reviewDelete(current);
      return;
    }
    const next = { ...current, ...update.patch };
    if (!validDraft.safeParse(next).success) {
      bridge.error("Check the proposed start and end times.");
      return;
    }
    bridge.save(next);
    expected.set(id, next);
  };
  return (event: MessageStreamEvent, bridge: CalendarBridge) => {
    if (
      event.type !== "action.result" ||
      event.data.status !== "completed" ||
      event.data.result.isError
    ) {
      return;
    }
    const { result } = event.data;
    switch (result.toolName) {
      case "show_calendar": {
        const parsed = actionSchema.safeParse(result.output);
        if (parsed.success) {
          bridge.navigate(new Date(`${parsed.data.date}T12:00:00`), parsed.data.view);
        }
        break;
      }
      case "calendar_controls": {
        applyView(result, bridge);
        break;
      }
      case "draft_event": {
        const parsed = validDraft.safeParse(result.output);
        if (parsed.success) {
          bridge.draft(parsed.data);
        }
        break;
      }
      case "create_event": {
        const parsed = createEventPayloadSchema.safeParse(result.output);
        if (!parsed.success || !validDraft.safeParse(parsed.data.event).success) {
          bridge.error("The event has invalid details.");
          return;
        }
        const next = parsed.data.event;
        if (bridge.getEvents().some((item) => item.id === next.id)) {
          return;
        }
        bridge.save(next);
        expected.set(next.id, next);
        break;
      }
      case "update_event":
      case "delete_event": {
        change(result, bridge);
        break;
      }
      default: {
        break;
      }
    }
  };
};
