import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth } from "date-fns";
import { z } from "zod";

import { calendarEventSchema } from "@/lib/event";
import type { CalendarEvent } from "@/lib/event";

/**
 * Per-turn schedule context the client ships in the chat request body.
 * The server is stateless: it appends this to the agent's instructions so
 * the model can answer schedule questions and target real event ids
 * without a read tool.
 */

export const calendarContextSchema = z.object({
  /** Events within the context window, sorted by start. */
  targetId: z.string().nullable(),
  truncated: z.boolean(),
  view: z.enum(["month", "week"]),
  focusDate: z.string(),
  events: z.array(calendarEventSchema),
  /** Human-readable local datetime including the weekday. */
  localNow: z.string(),
  /** Current datetime, ISO 8601 with UTC instant. */
  now: z.string(),
  /** IANA timezone, e.g. "America/Los_Angeles". */
  timeZone: z.string(),
});

export type CalendarContext = z.infer<typeof calendarContextSchema>;

const CONTEXT_WINDOW_DAYS = 45;
const CONTEXT_MAX_EVENTS = 300;

/** Builds the context from the current store snapshot (client-side). */
export const buildCalendarContext = (
  events: readonly CalendarEvent[],
  focusDate = new Date(),
  view: "week" | "month" = "month",
  targetId: string | null = null,
): CalendarContext => {
  const now = new Date();
  const windowMs = CONTEXT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const from = startOfWeek(view === "month" ? startOfMonth(focusDate) : focusDate).getTime();
  const to = endOfWeek(view === "month" ? endOfMonth(focusDate) : focusDate).getTime();
  const visible: CalendarEvent[] = [];
  const nearby: CalendarEvent[] = [];
  for (const event of events) {
    const start = Date.parse(event.start);
    const end = Date.parse(event.end);
    if (event.id === targetId) {
      visible.unshift(event);
    } else if (start <= to && end >= from) {
      visible.push(event);
    } else if (
      [now, focusDate].some(
        (date) => start <= date.getTime() + windowMs && end >= date.getTime() - windowMs,
      )
    ) {
      nearby.push(event);
    }
  }
  const candidates = [...visible, ...nearby];
  return {
    view,
    targetId,
    truncated: candidates.length > CONTEXT_MAX_EVENTS,
    focusDate: format(focusDate, "yyyy-MM-dd"),
    events: candidates
      .slice(0, CONTEXT_MAX_EVENTS)
      .toSorted((a, b) => a.start.localeCompare(b.start)),
    localNow: now.toLocaleString("en-US", {
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      month: "long",
      weekday: "long",
      year: "numeric",
    }),
    now: now.toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
};
