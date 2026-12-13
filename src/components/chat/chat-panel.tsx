"use client";

import { useEffect, useRef, useMemo, useState } from "react";

import type { EveMessage, EveMessagePart } from "eve/react";
import { useEveAgent } from "eve/react";
import {
  CalendarCheckIcon,
  CalendarMinusIcon,
  CalendarPlusIcon,
  CircleAlertIcon,
  KeyIcon,
  SendIcon,
  SparklesIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { z } from "zod";

import { ApiKeyDialog, GATEWAY_API_KEY_STORAGE_KEY } from "@/components/chat/api-key-dialog";
import { InlineActions } from "@/components/inline-actions";
import { calendarTurn } from "@/lib/calendar-actions";
import type { CalendarControls } from "@/lib/calendar-actions";
import type { CalendarEvent } from "@/lib/event";
import { createToolStream } from "@/lib/tool-stream";
import { resolveAuthHeaders, isAuthError } from "./gateway";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { buildCalendarContext } from "@/lib/calendar-context";
import { useEventStore } from "@/lib/event-store";
import { cn } from "cn";

const examplePrompts = [
  "Lunch with Sam tomorrow at noon",
  "Move my 3pm to Thursday",
  "What does next week look like?",
];

// -----------------------------------------------------------------------------
// Message rendering — eve's default reducer projects `agent.messages` in the
// AI SDK UIMessage convention: text parts plus `tool` parts.
// -----------------------------------------------------------------------------

type DynamicToolPart = Extract<EveMessagePart, { type: "tool" }>;

const calendarToolNameSchema = z.enum(["create_event", "update_event", "delete_event"]);

type CalendarToolName = z.infer<typeof calendarToolNameSchema>;

const TOOL_META = {
  create_event: { active: "Creating event", done: "Created event", icon: CalendarPlusIcon },
  delete_event: {
    active: "Preparing deletion",
    done: "Deletion requested",
    icon: CalendarMinusIcon,
  },
  update_event: { active: "Updating event", done: "Updated event", icon: CalendarCheckIcon },
} satisfies Record<
  CalendarToolName,
  { icon: typeof CalendarPlusIcon; active: string; done: string }
>;

/** Loose view of tool inputs, for the chip detail line only. */
const toolInputPreviewSchema = z.object({
  id: z.string().optional(),
  title: z.string().optional(),
});

const ToolChip = ({ part }: { part: DynamicToolPart }) => {
  const events = useEventStore((state) => state.events);

  const toolName = calendarToolNameSchema.safeParse(part.name);
  if (!toolName.success) {
    return null;
  }
  const meta = TOOL_META[toolName.data];

  const done = part.state === "completed";
  const failed = part.state === "failed" || part.state === "rejected";
  let label = `${meta.active}…`;
  if (done) {
    label = meta.done;
  } else if (failed) {
    label = "Something went wrong";
  }
  const Icon = failed ? CircleAlertIcon : meta.icon;

  let detail = "";
  if (part.state === "running" || part.state === "completed") {
    const input = toolInputPreviewSchema.safeParse(part.input);
    if (input.success) {
      detail =
        toolName.data === "create_event"
          ? (input.data.title ?? "")
          : (events.find((e) => e.id === input.data.id)?.title ?? "");
    }
  }

  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Icon className={cn("size-3.5 shrink-0", failed && "text-destructive")} />
      <span className="truncate">
        {label}
        {detail ? ` — ${detail}` : ""}
      </span>
    </div>
  );
};

const ChatMessage = ({ message }: { message: EveMessage }) => (
  <div className={cn("flex flex-col gap-1.5", message.role === "user" && "items-end")}>
    {message.parts.map((part, index) => {
      const key = `${message.id}-${index}`;
      if (part.type === "text" && part.text.length > 0) {
        return (
          <div
            key={key}
            className={cn(
              "max-w-[85%] rounded-lg px-2.5 py-1.5 text-sm whitespace-pre-wrap",
              message.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted",
            )}
          >
            {part.text}
          </div>
        );
      }
      if (part.type === "tool") {
        return <ToolChip key={key} part={part} />;
      }
      return null;
    })}
  </div>
);

const DeletionReview = ({
  item,
  count,
  onResolve,
}: {
  item: CalendarEvent;
  count: number;
  onResolve: () => void;
}) => {
  const confirm = () => {
    const store = useEventStore.getState();
    if (store.events.includes(item)) {
      store.deleteEvent(item.id);
    } else {
      toast.error("The event changed. Review it again.");
    }
    onResolve();
  };
  return (
    <div className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/5 px-3 py-2">
      <CalendarMinusIcon className="size-4 text-rose-500" />
      <div className="min-w-0 flex-1 text-xs">
        <div className="truncate font-semibold">Delete “{item.title}”?</div>
        <span className="text-muted-foreground">
          {item.start.replace("T", " ").slice(0, 16)}
          {count > 1 && ` · ${count} pending`}
        </span>
      </div>
      <Button variant="outline" size="sm" onClick={onResolve}>
        Keep
      </Button>
      <Button variant="destructive" size="sm" onClick={confirm}>
        Delete
      </Button>
    </div>
  );
};

export const ChatPanel = ({
  surface,
  view,
  focusDate,
  controls,
}: {
  surface: HTMLDivElement | null;
  view: "month" | "week";
  focusDate: Date | null;
  controls: Omit<CalendarControls, "theme" | "select">;
}) => {
  const [apiKey, , removeApiKey] = useLocalStorage(GATEWAY_API_KEY_STORAGE_KEY, "");
  const [showApiKeyDialog, setShowApiKeyDialog] = useState(false);
  const target = useEventStore((state) => state.target);
  const targetTitle = useEventStore(
    (state) => state.events.find((event) => event.id === target)?.title,
  );
  const viewLabel = view === "week" ? "Week" : "Month";
  const { setTheme } = useTheme();
  const turn = useRef<ReturnType<typeof calendarTurn> | null>(null);
  const [reviews, setReviews] = useState<CalendarEvent[]>([]);
  const [instruction, setInstruction] = useState("");
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const stream = useMemo(() => createToolStream(), []);
  const agent = useEveAgent({
    headers: resolveAuthHeaders,
    onError: (error) => {
      if (isAuthError(error)) {
        removeApiKey();
        toast.error("Invalid API key. Please enter a valid Vercel AI Gateway API key.");
        setShowApiKeyDialog(true);
      } else {
        toast.error(error.message || "Something went wrong");
      }
    },
    onEvent: (event) =>
      stream(event, (action) =>
        turn.current?.(action, {
          ...controls,
          theme: setTheme,
          select: (id) => useEventStore.setState({ target: id }),
          getEvents: () => useEventStore.getState().events,
          save: (next) => {
            const store = useEventStore.getState();
            const prior = store.events.find((item) => item.id === next.id);
            store.upsertEvent(next);
            toast.success(next.title, {
              description: prior ? "Updated event" : "Created event",
              action: {
                label: "Undo",
                onClick: () => {
                  if (!useEventStore.getState().events.includes(next)) {
                    toast.error("This event has changed since the edit.");
                    return;
                  }
                  if (prior) {
                    store.upsertEvent(prior);
                  } else {
                    store.deleteEvent(next.id);
                  }
                },
              },
            });
          },
          reviewDelete: (item) =>
            setReviews((queue) =>
              queue.some((existing) => existing.id === item.id) ? queue : [...queue, item],
            ),
          error: (message) => toast.error(message),
        }),
      ),
  });
  const { status, error } = agent;

  const isLoading = status !== "idle";
  const showKeyNotice = error !== undefined && isAuthError(error);

  // Pin to the bottom off the DOM rather than off message state: streaming
  // appends text into an existing node, and the "Thinking…" row and tool chips
  // change height on their own schedule.
  useEffect(() => {
    const container = scrollRef.current;
    if (container === null) {
      return;
    }
    const observer = new MutationObserver(() =>
      container.scrollTo({ top: container.scrollHeight }),
    );
    observer.observe(container, { characterData: true, childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const needsKey = !apiKey && process.env.NODE_ENV !== "development";

  const send = async (message: string) => {
    const trimmed = message.trim();
    if (!trimmed || isLoading) {
      return false;
    }
    if (needsKey) {
      setShowApiKeyDialog(true);
      return false;
    }
    const clientContext = buildCalendarContext(
      useEventStore.getState().events,
      focusDate ?? new Date(),
      view,
      target,
    );
    turn.current = calendarTurn(clientContext.events);
    try {
      await agent.send(trimmed, { clientContext });
      setInput("");
      return true;
    } catch {
      return false;
    }
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      {surface &&
        createPortal(
          <>
            {" "}
            <InlineActions
              label={targetTitle ?? viewLabel}
              prompts={
                target
                  ? [
                      [
                        "Find a gap",
                        "Reschedule the target event to the nearest free weekday slot during work hours.",
                      ],
                      [
                        "Add agenda",
                        "Write a concise agenda into the target event description, keeping existing details.",
                      ],
                    ]
                  : [
                      [
                        "Find time",
                        "Suggest three free 45-minute workday slots in the visible period. Check for overlaps.",
                      ],
                      [
                        "Block focus",
                        "Schedule a free 90-minute focus block on the next available weekday during work hours.",
                      ],
                      [
                        "Check conflicts",
                        "List overlapping events in the visible period and suggest fixes.",
                      ],
                    ]
              }
              placeholder="Schedule or move an event…"
              busy={isLoading}
              last={agent.messages.at(-1)}
              onRun={send}
              draft={instruction}
              onDraftChange={setInstruction}
              onCancel={() => agent.cancel()}
              onClearScope={target ? () => useEventStore.setState({ target: null }) : undefined}
            />
            {reviews[0] && (
              <DeletionReview
                item={reviews[0]}
                count={reviews.length}
                onResolve={() => setReviews((queue) => queue.slice(1))}
              />
            )}
          </>,
          surface,
        )}
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
        <SparklesIcon className="size-4 text-muted-foreground" />
        <span className="text-sm font-medium">Assistant</span>
        <div className="ml-auto flex items-center gap-1">
          {isLoading && <Spinner className="size-4" />}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Set API key"
            onClick={() => setShowApiKeyDialog(true)}
          >
            <KeyIcon />
          </Button>
        </div>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-3">
        {agent.messages.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              Manage your schedule in natural language. Try:
            </p>
            {examplePrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => send(prompt)}
                className="rounded-md border px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-muted"
              >
                {prompt}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {agent.messages.map((message) => (
              <ChatMessage key={message.id} message={message} />
            ))}
            {status === "busy" && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Spinner className="size-3.5" />
                Thinking…
              </div>
            )}
            {showKeyNotice && (
              <div className="rounded-md border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                The assistant needs a Vercel AI Gateway key —{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => setShowApiKeyDialog(true)}
                >
                  add yours
                </button>{" "}
                or set <code className="font-mono">AI_GATEWAY_API_KEY</code> on the server.
              </div>
            )}
          </div>
        )}
      </div>
      <form
        className="flex shrink-0 gap-2 border-t p-3"
        onSubmit={(formEvent) => {
          formEvent.preventDefault();
          send(input);
        }}
      >
        <Input
          value={input}
          onChange={(changeEvent) => setInput(changeEvent.target.value)}
          onFocus={() => {
            if (needsKey) {
              setShowApiKeyDialog(true);
            }
          }}
          placeholder="Ask about your schedule…"
          aria-label="Message the assistant"
        />
        <Button
          type="submit"
          size="icon"
          disabled={isLoading || input.trim().length === 0}
          aria-label="Send"
        >
          <SendIcon />
        </Button>
      </form>
      <ApiKeyDialog open={showApiKeyDialog} onOpenChange={setShowApiKeyDialog} />
    </div>
  );
};
