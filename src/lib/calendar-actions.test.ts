import assert from "node:assert/strict";
import { test } from "node:test";

import { calendarTurn } from "./calendar-actions";
import type { CalendarBridge } from "./calendar-actions";
import { buildCalendarContext } from "./calendar-context";
import type { CalendarEvent } from "./event";
import type { MessageStreamEvent } from "./tool-stream";

const event: CalendarEvent = {
  id: "a",
  title: "Planning",
  start: "2026-10-01T09:00:00",
  end: "2026-10-01T10:00:00",
  allDay: false,
};
const result = (
  toolName: string,
  output: Extract<MessageStreamEvent, { type: "action.result" }>["data"]["result"]["output"],
): MessageStreamEvent => ({
  type: "action.result",
  data: { status: "completed", result: { toolName, kind: "tool-result", callId: "test", output } },
});
const setup = () => {
  const state = { events: [event], log: new Array<string>() };
  const bridge: CalendarBridge = {
    getEvents: () => state.events,
    save: (next) => {
      state.events = [next];
      state.log.push("saved");
    },
    open: (item) => state.log.push(item.title),
    select: (id) => state.log.push(id ?? "clear"),
    theme: (name) => state.log.push(name),
    today: () => state.log.push("today"),
    navigate: (_, view) => state.log.push(view),
    draft: () => state.log.push("draft"),
    error: () => state.log.push("error"),
    reviewDelete: () => state.log.push("review"),
  };
  const turn = calendarTurn(state.events);
  return { state, run: (action: MessageStreamEvent) => turn(action, bridge) };
};

test("a turn can build on its own changes but cannot overwrite concurrent edits", () => {
  const { state, run } = setup();
  run(result("update_event", { id: "a", patch: { title: "Design" } }));
  run(result("update_event", { id: "a", patch: { color: "blue" } }));
  assert.deepEqual(state.events, [{ ...event, title: "Design", color: "blue" }]);
  state.events = [{ ...event, title: "Manual" }];
  run(result("update_event", { id: "a", patch: { title: "Stale" } }));
  assert.equal(state.events[0].title, "Manual");
  assert.deepEqual(state.log, ["saved", "saved", "error"]);
});
test("invalid times, drafts and requested deletions never commit", () => {
  const { state, run } = setup();
  run(result("update_event", { id: "a", patch: { end: "2026-10-01T08:00:00" } }));
  run(result("draft_event", { ...event }));
  run(result("delete_event", { id: "a" }));
  assert.deepEqual(state.log, ["error", "draft", "review"]);
  assert.deepEqual(state.events, [event]);
});
test("view tools open real events and ignore missing ids", () => {
  const { state, run } = setup();
  for (const id of ["missing", "a"]) {
    run(result("calendar_controls", { command: { action: "open", id } }));
  }
  run(result("calendar_controls", { command: { action: "theme", theme: "dark" } }));
  run(result("show_calendar", { date: "2026-10-08", view: "week" }));
  assert.deepEqual(state.log, ["Planning", "dark", "week"]);
});
test("a selected event and long-running events take priority under the context limit", () => {
  const events = Array.from({ length: 320 }, (_, index) => ({ ...event, id: String(index) }));
  const spanning = { ...event, id: "spanning", start: "2025-01-01T00:00:00" };
  const target = {
    ...event,
    id: "target",
    start: "2035-02-02T12:00:00",
    end: "2035-02-02T13:00:00",
  };
  const context = buildCalendarContext(
    [spanning, ...events, target],
    new Date(2026, 9, 1),
    "month",
    "target",
  );
  assert.equal(context.truncated, true);
  assert.equal(context.events.length, 300);
  assert.ok(context.events.includes(spanning));
  assert.ok(context.events.includes(target));
});
