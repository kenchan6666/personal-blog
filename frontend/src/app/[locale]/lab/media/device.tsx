"use client";
import { useState } from "react";
import { shortcut } from "./local";
const copy = {
  "zh-Hant": [
    "在裝置上取得連結",
    "建立捷徑，開啟「在分享表單中顯示」，接收 Safari 網頁。",
    "加入「在網頁上執行 JavaScript」，以捷徑輸入為網頁。貼上下方程式碼，再加入「複製到剪貼板」。",
    "用 Safari 開啟公開筆記，從分享選單執行捷徑，再回來貼上 MP4 連結。若顯示 No public MP4，該頁沒有可用的公開影片。",
    "複製程式碼",
    "已複製",
    "或選取已儲存的筆記網頁（HTML，最多 2 MiB）。僅在本機讀取。",
    "找不到唯一的公開 MP4，請檢查網頁檔案。",
    "已填入連結，請點擊「取得影片」。",
  ],
  "zh-Hans": [
    "在设备上获取链接",
    "新建快捷指令，开启「在共享表单中显示」，接收 Safari 网页。",
    "添加「在网页上运行 JavaScript」，将网页设为快捷指令输入。粘贴下方代码，再添加「拷贝至剪贴板」。",
    "用 Safari 打开公开笔记，从分享菜单运行快捷指令，再回来粘贴 MP4 链接。如果显示 No public MP4，该页面没有可用的公开视频。",
    "复制代码",
    "已复制",
    "或选择已保存的笔记网页（HTML，最多 2 MiB）。仅在本机读取。",
    "找不到唯一的公开 MP4，请检查 HTML 文件。",
    "已填入链接，请点击「获取视频」。",
  ],
  en: [
    "Get the link on this device",
    "Create a shortcut, enable Show in Share Sheet and accept Safari webpages.",
    "Add Run JavaScript on Web Page with Shortcut Input as the page. Paste the code below, then add Copy to Clipboard.",
    "Open the public note in Safari, run the shortcut from Share and paste the MP4 link here. “No public MP4” means no supported video was found.",
    "Copy code",
    "Copied",
    "Or choose a saved note page (HTML, up to 2 MiB). Read on this device only.",
    "No single public MP4 found. Check the HTML file.",
    "Link ready. Select Get video.",
  ],
};
export default function Device({
  locale,
  readPage,
}: {
  locale: keyof typeof copy;
  readPage: (file: File, ready: string, missing: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [title, one, two, three, code, done, html, missing, ready] =
    copy[locale];
  return (
    <details className="kl-local">
      <summary>{title}</summary>
      <div>
        <small>iPhone　/　Safari</small>
        <ol>
          <li>{one}</li>
          <li>{two}</li>
          <li>{three}</li>
        </ol>
        <textarea
          aria-label="Safari JavaScript"
          readOnly
          value={shortcut}
          onFocus={(e) => e.currentTarget.select()}
          spellCheck={false}
        />
        <button
          type="button"
          onClick={async (e) => {
            const area = e.currentTarget
              .previousElementSibling as HTMLTextAreaElement;
            try {
              await navigator.clipboard.writeText(shortcut);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            } catch {
              area.focus();
              area.select();
            }
          }}
        >
          {copied ? done : code}
        </button>
        <label>
          {html}
          <input
            type="file"
            accept="text/html,.html,.htm"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const panel = e.currentTarget.closest("details");
              if (panel) {
                panel.open = false;
                panel.querySelector("summary")?.focus();
              }
              readPage(file, ready, missing);
            }}
          />
        </label>
      </div>
    </details>
  );
}
