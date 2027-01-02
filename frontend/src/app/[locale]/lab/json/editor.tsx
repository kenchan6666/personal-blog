"use client";
import { useRef, useState } from "react";
import type { Labels } from "../copy";
import { formatJson } from "./format";

const example = '{"project":"K.Lab","seed":522,"tools":["terrain","json"]}';
export default function Formatter({ t }: { t: Labels }) {
  const [src, setSrc] = useState(example),
    [result, setResult] = useState(() => formatJson(example, 2));
  const [msg, say] = useState(""),
    [indent, setIndent] = useState<2 | 4>(2);
  const input = useRef<HTMLTextAreaElement>(null),
    output = useRef<HTMLTextAreaElement>(null);
  function edit(value: string) {
    setSrc(value);
    setResult("");
    say("");
  }
  function run(spaces: 0 | 2 | 4) {
    try {
      setResult(formatJson(src, spaces));
      say("");
    } catch (error) {
      setResult("");
      if (error instanceof RangeError) return say(t.size);
      const match = /position (\d+)/.exec(String(error));
      const offset = match ? Number(match[1]) : src.length;
      const lines = src.slice(0, offset).split("\n");
      say(
        match || /end of JSON/i.test(String(error))
          ? `${t.invalid} · ${t.line} ${lines.length} · ${t.column} ${lines[lines.length - 1].length + 1}`
          : t.invalid,
      );
      input.current?.focus();
      input.current?.setSelectionRange(offset, offset + 1);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(result);
      say(t.done);
    } catch {
      output.current?.select();
      say(t.manual);
    }
  }
  return (
    <>
      <div className="kl-bar">
        <button className="kl-primary" onClick={() => run(indent)}>
          {t.format}
        </button>
        <select
          aria-label={t.spaces}
          value={indent}
          onChange={(e) => {
            const n = Number(e.target.value) === 2 ? 2 : 4;
            setIndent(n);
            run(n);
          }}
        >
          {[2, 4].map((n) => (
            <option key={n} value={n}>
              {n} {t.spaces}
            </option>
          ))}
        </select>
        <button onClick={() => run(0)}>{t.compact}</button>
        <button disabled={!result} onClick={copy}>
          {t.copy}
        </button>
        <button onClick={() => edit("")}>{t.clear}</button>
      </div>
      <p role="status">{msg || t.local}</p>
      <div className="kl-grid kl-pair">
        <label>
          {t.input}
          <textarea
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            ref={input}
            value={src}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <label>
          {t.output}
          <textarea spellCheck={false} ref={output} readOnly value={result} />
        </label>
      </div>
    </>
  );
}
