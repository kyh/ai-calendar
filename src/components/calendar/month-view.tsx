"use client";

import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { format, isSameDay, isSameMonth, isToday, parseISO } from "date-fns";

import { eventColorClass } from "@/components/calendar/event-styles";
import { eventsOnDay, formatEventTime, monthGridDays } from "@/lib/date";
import type { CalendarEvent } from "@/lib/event";
import { cn } from "cn";

const MAX_CHIPS_PER_DAY = 3;

interface MonthViewProps {
  events: readonly CalendarEvent[];
  focusDate: Date;
  onDayClick: (day: Date) => void;
  onEventClick: (event: CalendarEvent) => void;
}

export const MonthView = ({ events, focusDate, onDayClick, onEventClick }: MonthViewProps) => {
  const days = monthGridDays(focusDate);
  return (
    <div className="flex h-full flex-col">
      <div className="grid grid-cols-7 border-b text-center text-xs font-medium text-muted-foreground">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label) => (
          <div key={label} className="py-1.5">
            {label}
          </div>
        ))}
      </div>
      <div
        className="grid min-h-[34rem] flex-1 grid-cols-7"
        style={{ gridAutoRows: "minmax(0, 1fr)" }}
      >
        {days.map((day) => {
          const dayEvents = eventsOnDay(events, day).toSorted((a, b) => {
            if (a.allDay !== b.allDay) {
              return a.allDay ? -1 : 1;
            }
            return a.start.localeCompare(b.start);
          });
          const overflow = dayEvents.length - MAX_CHIPS_PER_DAY;
          return (
            <div
              key={day.toISOString()}
              className={cn(
                "relative flex min-h-0 min-w-0 flex-col gap-0.5 overflow-y-auto border-r border-b p-1 text-left transition-colors last:border-r-0 hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                !isSameMonth(day, focusDate) && "bg-muted/30",
              )}
            >
              <button
                type="button"
                className="absolute inset-0 rounded focus-visible:outline-2 focus-visible:-outline-offset-2"
                aria-label={`Create event on ${format(day, "MMMM d, yyyy")}`}
                onClick={() => onDayClick(day)}
              />
              <span
                className={cn(
                  "pointer-events-none relative flex size-6 shrink-0 items-center justify-center rounded-full text-xs",
                  isToday(day) && "bg-[var(--agent-ink)] font-semibold text-primary-foreground",
                  !isToday(day) && !isSameMonth(day, focusDate) && "text-muted-foreground",
                )}
              >
                {format(day, "d")}
              </span>
              {dayEvents.slice(0, MAX_CHIPS_PER_DAY).map((event) => (
                <button
                  key={event.id}
                  type="button"
                  title={event.title}
                  onClick={() => onEventClick(event)}
                  className={cn(
                    "relative w-full shrink-0 truncate rounded-md border-l-2 px-1.5 py-0.5 text-left text-xs transition-colors",
                    eventColorClass(event.color),
                  )}
                >
                  {!event.allDay && isSameDay(parseISO(event.start), day) && (
                    <span className="mr-1 opacity-70 max-md:hidden">
                      {formatEventTime(event.start)}
                    </span>
                  )}
                  {event.title}
                </button>
              ))}
              {overflow > 0 && (
                <Popover>
                  <PopoverTrigger className="relative shrink-0 rounded px-1 text-left text-xs text-muted-foreground hover:bg-muted">
                    +{overflow} more
                  </PopoverTrigger>
                  <PopoverContent className="max-h-72 overflow-auto">
                    <strong className="text-sm">{format(day, "EEEE, MMM d")}</strong>
                    {dayEvents.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={cn(
                          "block w-full rounded-lg px-2 py-1 text-left text-xs",
                          eventColorClass(item.color),
                        )}
                        onClick={() => onEventClick(item)}
                      >
                        {item.allDay ? "All day" : formatEventTime(item.start)} · {item.title}
                      </button>
                    ))}
                  </PopoverContent>
                </Popover>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
