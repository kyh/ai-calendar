"use client";

import { useState } from "react";
import type { EveMessage, UseEveAgentReturn } from "eve/react";
import { ArrowUp, LoaderCircle, Sparkles, Square, X } from "lucide-react";
import { toast } from "sonner";

interface Props {
  label: string;
  placeholder: string;
  prompts: [string, string][];
  busy: boolean;
  last: EveMessage | undefined;
  draft: string;
  onDraftChange: (value: string) => void;
  onRun: (text: string) => Promise<boolean>;
  onCancel: UseEveAgentReturn["cancel"];
  onClearScope?: () => void;
}

export const InlineActions = ({
  label,
  placeholder,
  prompts,
  busy,
  last,
  draft,
  onDraftChange,
  onRun,
  onCancel,
  onClearScope,
}: Props) => {
  const [dismissed, setDismissed] = useState("");
  const reply =
    last?.role === "assistant" && dismissed !== last.id
      ? last.parts.map((part) => (part.type === "text" ? part.text : "")).join("")
      : "";
  const activity = last?.parts.findLast((part) => part.type === "tool" && part.state === "running");
  const progress = activity?.type === "tool" ? activity.label : "Working…";
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!busy && draft.trim() && (await onRun(draft))) {
      onDraftChange("");
    }
  };
  return (
    <div className="mx-3 my-2 min-w-0 @container">
      <form className="agent-strip" onSubmit={submit}>
        <strong aria-live="polite">
          {busy ? (
            <LoaderCircle size={15} className="motion-safe:animate-spin" />
          ) : (
            <Sparkles size={15} />
          )}
          <span className="max-w-28 truncate" title={label}>
            {busy ? progress : label}
          </span>
          {onClearScope && (
            <button type="button" aria-label="Clear target" onClick={onClearScope}>
              <X size={12} />
            </button>
          )}
        </strong>
        <input
          aria-label={placeholder}
          placeholder={placeholder}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          disabled={busy}
        />
        {busy ? (
          <button
            type="button"
            aria-label="Stop assistant"
            onClick={() => onCancel().catch(() => toast.error("Could not stop this run"))}
          >
            <Square size={14} fill="currentColor" />
          </button>
        ) : (
          <button type="submit" disabled={!draft.trim()} aria-label="Run instruction">
            <ArrowUp size={15} />
          </button>
        )}
        <div className="flex min-w-0 gap-1 overflow-x-auto @max-2xl:w-full">
          {prompts.map(([name, task]) => (
            <button
              key={name}
              type="button"
              disabled={busy}
              title={task}
              onClick={() => onRun(task)}
            >
              {name}
            </button>
          ))}
        </div>
      </form>
      {reply && last && (
        <output className="agent-answer block">
          <button
            type="button"
            className="float-right ml-2 rounded p-1 hover:bg-background"
            aria-label="Dismiss result"
            onClick={() => setDismissed(last.id)}
          >
            <X size={14} />
          </button>
          {reply}
        </output>
      )}
    </div>
  );
};
