"use client";

import { useState } from "react";
import { format, parseISO, set } from "date-fns";
import { CalendarIcon, Trash2Icon } from "lucide-react";

import { EventAssist } from "./event-assist";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toLocalIso } from "@/lib/date";
import { eventColors, eventColorSchema } from "@/lib/event";
import type { CalendarEvent, CalendarEventInput, EventColor } from "@/lib/event";
import { useEventStore } from "@/lib/event-store";

export type EventDialogState =
  | { mode: "closed" }
  | { mode: "create"; start: Date; allDay: boolean; draft?: CalendarEventInput }
  | { mode: "edit"; event: CalendarEvent };

interface FormValues {
  title: string;
  allDay: boolean;
  startDate: Date;
  startTime: string;
  endDate: Date;
  endTime: string;
  color: EventColor;
  description: string;
}

const eventValues = (event: CalendarEventInput): FormValues => {
  const start = parseISO(event.start);
  const end = parseISO(event.end);
  return {
    allDay: event.allDay,
    color: event.color ?? "default",
    description: event.description ?? "",
    endDate: end,
    endTime: format(end, "HH:mm"),
    startDate: start,
    startTime: format(start, "HH:mm"),
    title: event.title,
  };
};
const initialValues = (state: Exclude<EventDialogState, { mode: "closed" }>): FormValues => {
  if (state.mode === "edit") {
    return eventValues(state.event);
  }
  if (state.draft) {
    return eventValues(state.draft);
  }
  const { start } = state;
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    allDay: state.allDay,
    color: "default",
    description: "",
    endDate: end,
    endTime: format(end, "HH:mm"),
    startDate: start,
    startTime: format(start, "HH:mm"),
    title: "",
  };
};

const combine = (date: Date, time: string): Date => {
  const [rawHours, rawMinutes] = time.split(":");
  const hours = Math.trunc(Number(rawHours ?? ""));
  const minutes = Math.trunc(Number(rawMinutes ?? ""));
  return set(date, {
    hours: Number.isNaN(hours) ? 0 : hours,
    milliseconds: 0,
    minutes: Number.isNaN(minutes) ? 0 : minutes,
    seconds: 0,
  });
};

const EventForm = ({
  state,
  onClose,
  onAsk,
}: {
  state: Exclude<EventDialogState, { mode: "closed" }>;
  onClose: () => void;
  onAsk: () => void;
}) => {
  const [values, setValues] = useState<FormValues>(() => initialValues(state));
  const [error, setError] = useState<string | undefined>();
  const addEvent = useEventStore((store) => store.addEvent);
  const updateEvent = useEventStore((store) => store.updateEvent);
  const deleteEvent = useEventStore((store) => store.deleteEvent);

  const start = values.allDay
    ? set(values.startDate, { hours: 0, milliseconds: 0, minutes: 0, seconds: 0 })
    : combine(values.startDate, values.startTime);
  const end = values.allDay
    ? set(values.endDate, { hours: 23, milliseconds: 0, minutes: 59, seconds: 59 })
    : combine(values.endDate, values.endTime);
  const draft = {
    allDay: values.allDay,
    color: values.color,
    description: values.description,
    title: values.title,
    start: toLocalIso(start),
    end: toLocalIso(end),
  };
  const [beforeSuggestion, setBeforeSuggestion] = useState<FormValues | null>(null);
  const submit = (formEvent: React.FormEvent) => {
    formEvent.preventDefault();
    const title = values.title.trim();
    if (title.length === 0) {
      setError("Title is required.");
      return;
    }
    if (end < start) {
      setError("End must be after start.");
      return;
    }
    const description = values.description.trim();
    if (state.mode === "edit") {
      if (!useEventStore.getState().events.includes(state.event)) {
        setError("This event changed. Reopen it to review the latest details.");
        return;
      }
      // Always include description + color so clears (empty / "default") apply
      // — the store folds the patch over the event, so omitting a field keeps
      // the old value instead of removing it.
      updateEvent(state.event.id, {
        allDay: values.allDay,
        color: values.color === "default" ? undefined : values.color,
        description: description.length > 0 ? description : undefined,
        end: toLocalIso(end),
        start: toLocalIso(start),
        title,
      });
    } else {
      const input: CalendarEventInput = {
        allDay: values.allDay,
        color: values.color === "default" ? undefined : values.color,
        description: description.length > 0 ? description : undefined,
        end: toLocalIso(end),
        start: toLocalIso(start),
        title,
      };
      addEvent(input);
    }
    onClose();
  };

  const dateField = (
    label: string,
    dateKey: "startDate" | "endDate",
    timeKey: "startTime" | "endTime",
  ) => (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex gap-2">
        <Popover>
          <PopoverTrigger
            render={<Button variant="outline" className="flex-1 justify-start font-normal" />}
          >
            <CalendarIcon />
            {format(values[dateKey], "EEE, MMM d, yyyy")}
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0">
            <Calendar
              mode="single"
              selected={values[dateKey]}
              onSelect={(selected) => {
                if (selected !== undefined) {
                  setValues((previous) => ({ ...previous, [dateKey]: selected }));
                }
              }}
            />
          </PopoverContent>
        </Popover>
        {!values.allDay && (
          <Input
            type="time"
            className="w-28"
            value={values[timeKey]}
            onChange={(changeEvent) =>
              setValues((previous) => ({
                ...previous,
                [timeKey]: changeEvent.target.value,
              }))
            }
          />
        )}
      </div>
    </Field>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{state.mode === "edit" ? "Edit event" : "New event"}</DialogTitle>
        <DialogDescription>
          {state.mode === "edit"
            ? "Update the details of this event."
            : "Add an event to your calendar."}
        </DialogDescription>
      </DialogHeader>
      <EventAssist
        draft={draft}
        id={state.mode === "edit" ? state.event.id : null}
        onSuggest={(suggestion) => {
          setBeforeSuggestion(values);
          setValues(eventValues(suggestion));
          setError(undefined);
        }}
      />
      {beforeSuggestion && (
        <div className="flex items-center justify-between rounded-lg bg-blue-500/10 px-3 py-1 text-xs">
          Review changes before saving
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setValues(beforeSuggestion);
              setBeforeSuggestion(null);
            }}
          >
            Undo
          </Button>
        </div>
      )}
      <form onSubmit={submit}>
        <FieldGroup className="my-4 gap-4">
          <Field>
            <FieldLabel htmlFor="event-title">Title</FieldLabel>
            <Input
              id="event-title"
              autoFocus
              placeholder="Lunch with Sam"
              value={values.title}
              onChange={(changeEvent) =>
                setValues((previous) => ({
                  ...previous,
                  title: changeEvent.target.value,
                }))
              }
            />
          </Field>
          <Field orientation="horizontal">
            <FieldLabel htmlFor="event-all-day">All day</FieldLabel>
            <Switch
              id="event-all-day"
              checked={values.allDay}
              onCheckedChange={(checked) =>
                setValues((previous) => ({ ...previous, allDay: checked }))
              }
            />
          </Field>
          {dateField("Start", "startDate", "startTime")}
          {dateField("End", "endDate", "endTime")}
          <Field>
            <FieldLabel>Color</FieldLabel>
            <Select
              value={values.color}
              onValueChange={(value) => {
                const parsed = eventColorSchema.safeParse(value);
                if (parsed.success) {
                  setValues((previous) => ({ ...previous, color: parsed.data }));
                }
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {eventColors.map((color) => (
                  <SelectItem key={color} value={color}>
                    <span className="capitalize">{color}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="event-description">Description</FieldLabel>
            <Textarea
              id="event-description"
              placeholder="Optional notes"
              rows={2}
              value={values.description}
              onChange={(changeEvent) =>
                setValues((previous) => ({
                  ...previous,
                  description: changeEvent.target.value,
                }))
              }
            />
          </Field>
          {error !== undefined && <FieldError>{error}</FieldError>}
        </FieldGroup>
        {state.mode === "edit" && (
          <Button
            className="mb-3 w-full"
            variant="secondary"
            disabled={JSON.stringify(values) !== JSON.stringify(initialValues(state))}
            type="button"
            onClick={() => {
              useEventStore.setState({ target: state.event.id });
              onAsk();
              onClose();
            }}
          >
            Ask AI about this event
          </Button>
        )}
        <DialogFooter>
          {state.mode === "edit" && (
            <Button
              type="button"
              variant="destructive"
              className="mr-auto"
              onClick={() => {
                if (!useEventStore.getState().events.includes(state.event)) {
                  setError("This event changed. Reopen it before deleting.");
                  return;
                }
                deleteEvent(state.event.id);
                onClose();
              }}
            >
              <Trash2Icon />
              Delete
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{state.mode === "edit" ? "Save" : "Create"}</Button>
        </DialogFooter>
      </form>
    </>
  );
};

interface EventDialogProps {
  state: EventDialogState;
  onClose: () => void;
  onAsk: () => void;
}

export const EventDialog = ({ state, onClose, onAsk }: EventDialogProps) => (
  <Dialog
    open={state.mode !== "closed"}
    onOpenChange={(open) => {
      if (!open) {
        onClose();
      }
    }}
  >
    {state.mode !== "closed" && (
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-2 overflow-y-auto sm:max-w-lg">
        <EventForm onAsk={onAsk} state={state} onClose={onClose} />
      </DialogContent>
    )}
  </Dialog>
);
