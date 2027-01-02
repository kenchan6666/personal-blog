"use client";

import { type MouseEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/config";
import { streamPublicGuide, type PublicGuideMessage } from "@/lib/api";
import {
  guidePromptsForPath,
  resolveInternalGuideHref,
} from "@/lib/guide-context";
import { nextTypedText, typewriterDelayMs } from "@/lib/guide-typewriter";
import { MarkdownBody } from "./markdown-body";

type Props = {
  locale: Locale;
  pathname: string;
  dict: Dictionary["guide"];
  open: boolean;
  onClose: () => void;
};

type DisplayMessage = PublicGuideMessage & { id: string };

function useGuideTypewriter(target: string) {
  const [shown, setShown] = useState("");
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduce(mq.matches);
    const frame = window.requestAnimationFrame(sync);
    mq.addEventListener("change", sync);
    return () => {
      window.cancelAnimationFrame(frame);
      mq.removeEventListener("change", sync);
    };
  }, []);

  const from = target.startsWith(shown) ? shown : "";
  const text = reduce ? target : from;
  const typing = !reduce && Boolean(target) && text !== target;

  useEffect(() => {
    if (!typing) return undefined;
    const timer = window.setTimeout(
      () => {
        setShown(nextTypedText(from, target));
      },
      typewriterDelayMs(from, target),
    );
    return () => window.clearTimeout(timer);
  }, [from, target, typing]);

  return { text, typing };
}

function errorText(code: string, dict: Dictionary["guide"]): string {
  if (code === "public_agent_busy") {
    return dict.busy;
  }
  if (
    code === "public_agent_rate_limited" ||
    code === "public_agent_request_in_progress"
  ) {
    return dict.rateLimited;
  }
  if (code === "public_agent_daily_budget_reached") {
    return dict.dailyLimit;
  }
  return dict.unavailable;
}

export function PublicGuide({ locale, pathname, dict, open, onClose }: Props) {
  const router = useRouter();
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [idleSince, setIdleSince] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const prompts = guidePromptsForPath(pathname, dict);
  const liveAssistant = [...messages]
    .reverse()
    .find((item) => item.role === "assistant");
  const { text: typed, typing } = useGuideTypewriter(
    liveAssistant?.content ?? "",
  );
  const liveText = Boolean(typed.trim());
  const awaitingTurn = sending || typing;
  const gapKey = `${sending ? "1" : "0"}:${typed}`;
  const awaitingMore = idleSince === gapKey && awaitingTurn && !typing;
  const closeRef = useRef<HTMLButtonElement>(null);
  const isToolWait = sending && liveText && awaitingMore;
  const isStreaming = awaitingTurn && liveText && !awaitingMore;

  function focusGuide() {
    const target =
      inputRef.current?.disabled ||
      window.matchMedia("(pointer: coarse), (max-width: 760px)").matches
        ? closeRef.current
        : (inputRef.current ?? closeRef.current);
    target?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!sending && !typing) return undefined;
    const timer = window.setTimeout(() => setIdleSince(gapKey), 850);
    return () => window.clearTimeout(timer);
  }, [gapKey, sending, typing]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(focusGuide);
    const root = document.documentElement;
    root.classList.add("is-guide-locked");
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      root.classList.remove("is-guide-locked");
    };
  }, [onClose, open]);

  useEffect(() => {
    if (!messages.length) return;
    endRef.current?.scrollIntoView({
      behavior:
        typing || window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      block: "nearest",
    });
  }, [messages, typed, typing]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function resetConversation() {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setInput("");
    setError("");
    setSending(false);
    setIdleSince("");
    window.requestAnimationFrame(focusGuide);
  }

  function onMessageClick(event: MouseEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
    if (!anchor) return;
    const internalHref = resolveInternalGuideHref(
      anchor.getAttribute("href"),
      window.location.origin,
    );
    if (!internalHref) return;
    event.preventDefault();
    onClose();
    router.push(internalHref);
  }

  async function ask(question: string) {
    const text = question.trim();
    if (!text || sending || typing) return;
    const history: PublicGuideMessage[] = messages
      .filter((message) => message.content.trim())
      .map(({ role, content }) => ({ role, content }))
      .slice(-6);
    const userId = crypto.randomUUID();
    const assistantId = crypto.randomUUID();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setMessages((current) => [
      ...current,
      { id: userId, role: "user", content: text },
      { id: assistantId, role: "assistant", content: "" },
    ]);
    setInput("");
    setError("");
    setSending(true);
    try {
      await streamPublicGuide(
        locale,
        text,
        history,
        (delta) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId
                ? { ...message, content: message.content + delta }
                : message,
            ),
          );
        },
        { pagePath: pathname, signal: ctrl.signal },
      );
    } catch (reason) {
      if (ctrl.signal.aborted) return;
      const code = reason instanceof Error ? reason.message : "";
      setError(errorText(code, dict));
      setMessages((current) =>
        current.filter(
          (message) =>
            message.id !== assistantId || message.content.trim().length > 0,
        ),
      );
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
        setSending(false);
      }
    }
  }

  return (
    <div
      className={`public-guide${open ? " is-open" : ""}`}
      aria-hidden={!open}
      inert={!open}
    >
      <button
        type="button"
        className="public-guide-scrim"
        aria-label={dict.close}
        tabIndex={-1}
        onClick={onClose}
      />
      <section
        className="public-guide-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="public-guide-title"
      >
        <header className="public-guide-header">
          <span className="k-mark" aria-hidden="true" />
          <h2 id="public-guide-title">{dict.eyebrow}</h2>
          {messages.length > 0 ? (
            <button
              type="button"
              className="icon-btn"
              aria-label={dict.reset}
              title={dict.reset}
              onClick={resetConversation}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            className="icon-btn"
            ref={closeRef}
            aria-label={dict.close}
            onClick={onClose}
          >
            {"\u00d7"}
          </button>
        </header>

        <div
          className="public-guide-messages"
          aria-live="polite"
          onClick={onMessageClick}
        >
          {messages.length === 0 ? (
            <div className="public-guide-welcome">
              <h3 className="display-font">
                {dict.title}
                <span aria-hidden="true">.</span>
              </h3>
              <p>{dict.intro}</p>
              <div className="public-guide-prompts">
                {prompts.map((prompt, index) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={awaitingTurn}
                    onClick={() => void ask(prompt)}
                  >
                    <span aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {prompt}
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      aria-hidden="true"
                    >
                      <path d="M4 16 16 4M5 4h11v11" />
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {messages.map((message) => {
            const live = message.id === liveAssistant?.id;
            const source =
              live && message.role === "assistant" ? typed : message.content;
            return (
              <article
                key={message.id}
                className={`public-guide-message is-${message.role}${
                  awaitingTurn && live
                    ? isStreaming
                      ? " is-streaming"
                      : " is-thinking"
                    : ""
                }`}
              >
                {message.role === "assistant" ? (
                  source ? (
                    <>
                      <MarkdownBody source={source} />
                      {awaitingTurn && live ? (
                        isToolWait ? (
                          <span
                            className="agent-thinking"
                            aria-label={dict.thinking}
                          >
                            <i />
                            <i />
                            <i />
                            <i />
                          </span>
                        ) : (
                          <span
                            className="agent-stream-caret"
                            aria-hidden="true"
                          />
                        )
                      ) : null}
                    </>
                  ) : (
                    <span
                      className="agent-thinking"
                      aria-label={dict.waitingModel}
                    >
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                  )
                ) : (
                  <p>{message.content}</p>
                )}
              </article>
            );
          })}
          {messages.length > 0 && <div ref={endRef} />}
        </div>

        <form
          className="public-guide-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void ask(input);
          }}
        >
          {error ? <p className="public-guide-error">{error}</p> : null}
          <div>
            <textarea
              ref={inputRef}
              rows={2}
              maxLength={400}
              value={input}
              disabled={awaitingTurn}
              aria-label={dict.placeholder}
              placeholder={dict.placeholder}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  event.nativeEvent.keyCode !== 229
                ) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button
              type="submit"
              disabled={awaitingTurn || !input.trim()}
              aria-label={dict.send}
            >
              {awaitingTurn ? (
                "…"
              ) : (
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden="true"
                >
                  <path d="M12 21V4m-8 8 8-8 8 8" />
                </svg>
              )}
            </button>
          </div>
          <p>{dict.privacy}</p>
        </form>
      </section>
    </div>
  );
}
