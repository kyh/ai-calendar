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
  ArrowUpIcon,
  XIcon,
  SparklesIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { z } from "zod";

import { ApiKeyDialog, GATEWAY_API_KEY_STORAGE_KEY } from "@/components/chat/api-key-dialog";
import { calendarTurn } from "@/lib/calendar-actions";
import type { CalendarControls } from "@/lib/calendar-actions";
import type { CalendarEvent } from "@/lib/event";
import { createToolStream } from "@/lib/tool-stream";
import { resolveAuthHeaders, isAuthError } from "./gateway";
import { Button } from "@/components/ui/button";
import Image from "next/image";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { buildCalendarContext } from "@/lib/calendar-context";
import { useEventStore } from "@/lib/event-store";
import { cn } from "cn";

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
  open,
  onOpenChange,
  view,
  focusDate,
  controls,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
  const [width, setWidth] = useState(360);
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
  const actions = target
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
        ["Check conflicts", "List overlapping events in the visible period and suggest fixes."],
      ];
  return (
    <aside
      aria-label="AI assistant"
      hidden={!open}
      style={{ width }}
      className="relative z-20 flex min-h-0 max-w-[48vw] shrink-0 flex-col border-l bg-background max-md:fixed max-md:inset-0 max-md:w-full! max-md:max-w-none hidden:hidden"
    >
      <button
        type="button"
        aria-label="Resize assistant"
        title="Drag or use arrow keys to resize"
        className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize touch-none hover:bg-ring/20 focus-visible:bg-ring/30 md:block"
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            setWidth(
              Math.max(300, Math.min(window.innerWidth * 0.48, window.innerWidth - event.clientX)),
            );
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            setWidth(
              Math.max(
                300,
                Math.min(window.innerWidth * 0.48, width + (event.key === "ArrowLeft" ? 24 : -24)),
              ),
            );
          }
        }}
      />
      <div id="assistant-history" className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <SparklesIcon className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-medium">{targetTitle ?? viewLabel}</h2>
          {target && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => useEventStore.setState({ target: null })}
            >
              Clear target
            </Button>
          )}
          {isLoading && (
            <Button size="xs" onClick={() => agent.cancel()}>
              Stop
            </Button>
          )}
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close assistant"
              onClick={() => onOpenChange(false)}
            >
              <XIcon />
            </Button>
          </div>
        </div>
        {reviews[0] && (
          <DeletionReview
            item={reviews[0]}
            count={reviews.length}
            onResolve={() => setReviews((queue) => queue.slice(1))}
          />
        )}
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="flex flex-col gap-3 p-4 wrap-anywhere">
            {agent.messages.length === 0 && (
              <div className="flex flex-col items-center gap-5 py-5">
                <Image
                  src="/logo-3d.webp"
                  width={80}
                  height={80}
                  alt=""
                  unoptimized
                  className="drop-shadow-md"
                />
                <div className="flex w-full flex-col gap-2">
                  {actions.map(([label, prompt]) => (
                    <Button
                      key={label}
                      variant="outline"
                      size="sm"
                      className="h-auto max-w-full justify-start whitespace-normal py-2.5 text-left text-sm font-normal"
                      onClick={() => send(prompt)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {agent.messages.map((message) => (
              <ChatMessage key={message.id} message={message} />
            ))}
            {status === "busy" && <p className="text-xs text-muted-foreground">Thinking…</p>}
            {showKeyNotice && (
              <p className="text-xs text-muted-foreground">
                The assistant needs a Vercel AI Gateway key.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => setShowApiKeyDialog(true)}
                >
                  Set API key
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
      <form
        className="border-t p-3"
        onSubmit={(event) => {
          event.preventDefault();
          send(input);
        }}
      >
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-1 rounded-xl border bg-muted/40 p-1.5 focus-within:ring-2 focus-within:ring-ring/50">
          <Textarea
            aria-label="Message the assistant"
            placeholder="Ask about your schedule…"
            value={input}
            rows={1}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send(input);
              }
            }}
            disabled={isLoading}
            className="max-h-28 min-h-16 min-w-0 basis-full resize-none border-0 px-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Set API key"
            onClick={() => setShowApiKeyDialog(true)}
          >
            <KeyIcon className="text-muted-foreground" />
          </Button>
          <Button
            type="submit"
            size="icon-sm"
            disabled={!input.trim() || isLoading}
            aria-label="Send prompt"
          >
            {isLoading ? <Spinner className="size-4" /> : <ArrowUpIcon />}
          </Button>
        </div>
      </form>
      <ApiKeyDialog open={showApiKeyDialog} onOpenChange={setShowApiKeyDialog} />
    </aside>
  );
};
