export interface StarterFile {
  path: string;
  content: string;
}

export const APPFORGE_BRIDGE_SCRIPT_PATH = "public/__appforge-bridge.js";

export const APPFORGE_BRIDGE_SCRIPT_CONTENT = `(function () {
  if (typeof window === "undefined" || window.parent === window) return;
  if (window.__appforgeBridgeVersion === 3) return;
  window.__appforgeBridgeActive = true;
  window.__appforgeBridgeVersion = 3;

  var lastKey = "";
  var lastSentAt = 0;

  function sendError(kind, summary, details, status) {
    try {
      var cleanSummary = String(summary || "Client runtime error").slice(0, 180);
      var key = kind + ":" + cleanSummary.slice(0, 80);
      var now = Date.now();
      if (key === lastKey && now - lastSentAt < 3500) return;
      lastKey = key;
      lastSentAt = now;

      window.parent.postMessage(
        {
          source: "appforge-preview-error",
          kind: kind,
          summary: cleanSummary,
          details: String(details || cleanSummary).slice(0, 2200),
          httpStatus: typeof status === "number" ? status : 0,
          fingerprint: kind + ":" + key,
          href: window.location.href,
        },
        "*"
      );
    } catch (_) {}
  }

  function formatConsoleArg(arg) {
    if (arg == null) return "";
    if (typeof arg === "string") return arg;
    if (arg instanceof Error) return arg.stack || arg.message || String(arg);
    try {
      return JSON.stringify(arg);
    } catch (_) {
      return String(arg);
    }
  }

  var origConsoleError = console.error;
  if (typeof origConsoleError === "function") {
    console.error = function () {
      try {
        var parts = [];
        for (var i = 0; i < arguments.length; i++) {
          var formatted = formatConsoleArg(arguments[i]);
          if (formatted) parts.push(formatted);
        }
        var joined = parts.join(" ").replace(/\\s+/g, " ").trim();
        // Capture real React / Next.js / runtime errors while filtering non-fatal dev warnings
        var isFatalConsole =
          /Hydration failed|Text content does not match|There was an error while hydrating|Invalid hook call|Uncaught |TypeError:|ReferenceError:|SyntaxError:|RangeError:|Error: Invalid src prop|unconfigured host|ChunkLoadError|The above error occurred in/i.test(
            joined
          );
        var isNoisyWarning =
          /Download the React DevTools|Warning: Each child in a list|Warning: validateDOMNesting|findDOMNode is deprecated/i.test(
            joined
          );
        if (joined && isFatalConsole && !isNoisyWarning) {
          sendError(
            "console",
            joined.slice(0, 160),
            "Browser console.error on " + window.location.pathname + ":\\n" + joined.slice(0, 1800),
            0
          );
        }
      } catch (_) {}
      return origConsoleError.apply(console, arguments);
    };
  }

  window.addEventListener("error", function (event) {
    var err = event.error;
    var msg = (err && err.message) || event.message || "Uncaught browser error";
    var stack =
      (err && err.stack) ||
      (event.filename ? event.filename + ":" + event.lineno + ":" + event.colno : msg);
    sendError("runtime", msg, stack, 0);
  });

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    var msg =
      (reason && reason.message) ||
      (typeof reason === "string" ? reason : "Unhandled Promise rejection");
    var stack = (reason && reason.stack) || msg;
    sendError("promise", msg, stack, 0);
  });

  var origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function () {
      var args = arguments;
      var reqUrl = typeof args[0] === "string" ? args[0] : (args[0] && args[0].url) || "";
      var reqMethod =
        (args[1] && args[1].method) ||
        (args[0] && typeof args[0] === "object" && args[0].method) ||
        "GET";
      reqMethod = String(reqMethod || "GET").toUpperCase();
      return origFetch.apply(this, args).then(function (res) {
        var isBrokenApi =
          res &&
          reqUrl.indexOf("/api/") !== -1 &&
          (res.status >= 500 || res.status === 404 || res.status === 405);
        if (isBrokenApi) {
          res
            .clone()
            .text()
            .then(function (bodyText) {
              sendError(
                "api",
                reqMethod + " " + reqUrl + " failed with HTTP " + res.status,
                "Request: " + reqMethod + " " + reqUrl + "\\nStatus: " + res.status + "\\nResponse: " + bodyText.slice(0, 1200),
                res.status
              );
            })
            .catch(function () {
              sendError(
                "api",
                reqMethod + " " + reqUrl + " failed with HTTP " + res.status,
                reqMethod + " " + reqUrl,
                res.status
              );
            });
        }
        return res;
      });
    };
  }

  // Detect Next.js dev error overlay (<nextjs-portal>) if rendered after mount
  function inspectNextErrorOverlay() {
    try {
      var portal = document.querySelector("nextjs-portal");
      if (!portal || !portal.shadowRoot) return;
      var overlayText = (portal.shadowRoot.textContent || "").replace(/\\s+/g, " ").trim();
      if (
        overlayText &&
        /Unhandled Runtime Error|Server Error|Build Error|Failed to compile|TypeError|ReferenceError|Module not found/i.test(
          overlayText
        )
      ) {
        sendError(
          "nextjs-overlay",
          overlayText.slice(0, 160),
          "Next.js dev overlay error on " + window.location.pathname + ":\\n" + overlayText.slice(0, 1800),
          0
        );
      }
    } catch (_) {}
  }
  setTimeout(inspectNextErrorOverlay, 1600);

  // === Visual Click-to-Edit Element Picker (v2) ===
  var pickerActive = false;
  var overlayEl = null;
  var labelEl = null;
  var hoveredEl = null;

  function ensureOverlay() {
    if (overlayEl && labelEl) return;
    overlayEl = document.createElement("div");
    overlayEl.setAttribute("data-appforge-picker", "1");
    overlayEl.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #6366f1;background:rgba(99,102,241,0.14);border-radius:6px;box-sizing:border-box;display:none;transition:all 50ms ease;box-shadow:0 0 0 1px rgba(255,255,255,0.25) inset;";

    labelEl = document.createElement("div");
    labelEl.setAttribute("data-appforge-picker", "1");
    labelEl.style.cssText =
      "position:fixed;pointer-events:none;z-index:2147483647;background:#4f46e5;color:#ffffff;font:600 11px/1.2 ui-sans-serif,system-ui,-apple-system,sans-serif;padding:3px 7px;border-radius:5px;white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis;box-shadow:0 4px 12px rgba(0,0,0,0.35);display:none;";

    document.documentElement.appendChild(overlayEl);
    document.documentElement.appendChild(labelEl);
  }

  function hideOverlay() {
    if (overlayEl) overlayEl.style.display = "none";
    if (labelEl) labelEl.style.display = "none";
    hoveredEl = null;
  }

  function buildSelector(el) {
    var parts = [];
    var cur = el;
    var depth = 0;
    while (cur && cur.nodeType === 1 && depth < 5) {
      var tag = cur.tagName.toLowerCase();
      if (cur.id) {
        parts.unshift(tag + "#" + cur.id);
        break;
      }
      var idx = 1;
      var sib = cur.previousElementSibling;
      while (sib) {
        if (sib.tagName === cur.tagName) idx++;
        sib = sib.previousElementSibling;
      }
      parts.unshift(idx > 1 ? tag + ":nth-of-type(" + idx + ")" : tag);
      if (tag === "main" || tag === "body") break;
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(" > ");
  }

  function getElementText(el) {
    var raw = (el.innerText || el.textContent || "").replace(/\\s+/g, " ").trim();
    return raw.slice(0, 120);
  }

  function getElementClass(el) {
    if (typeof el.className === "string") return el.className.replace(/\\s+/g, " ").trim().slice(0, 240);
    if (el.className && typeof el.className.baseVal === "string") {
      return el.className.baseVal.replace(/\\s+/g, " ").trim().slice(0, 240);
    }
    return "";
  }

  function highlightElement(el) {
    if (!el || el.nodeType !== 1 || el.getAttribute("data-appforge-picker") === "1") return;
    if (el === document.documentElement || el === document.body) {
      hideOverlay();
      return;
    }
    ensureOverlay();
    hoveredEl = el;
    var rect = el.getBoundingClientRect();
    overlayEl.style.display = "block";
    overlayEl.style.top = rect.top + "px";
    overlayEl.style.left = rect.left + "px";
    overlayEl.style.width = rect.width + "px";
    overlayEl.style.height = rect.height + "px";

    var tag = el.tagName.toLowerCase();
    var txt = getElementText(el);
    var labelText = txt ? "<" + tag + '> "' + txt.slice(0, 28) + (txt.length > 28 ? "…" : "") + '"' : "<" + tag + ">";
    labelEl.textContent = labelText;
    labelEl.style.display = "block";
    var topPos = rect.top - 24;
    if (topPos < 4) topPos = Math.min(window.innerHeight - 26, rect.bottom + 4);
    var leftPos = Math.max(4, Math.min(window.innerWidth - 200, rect.left));
    labelEl.style.top = topPos + "px";
    labelEl.style.left = leftPos + "px";
  }

  function onMouseMove(event) {
    if (!pickerActive) return;
    var target = document.elementFromPoint(event.clientX, event.clientY);
    if (target && target !== hoveredEl) {
      highlightElement(target);
    }
  }

  function onMouseLeave() {
    if (pickerActive) hideOverlay();
  }

  function onClickCapture(event) {
    if (!pickerActive) return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
    var target = document.elementFromPoint(event.clientX, event.clientY) || event.target;
    if (!target || target.nodeType !== 1 || target.getAttribute("data-appforge-picker") === "1") return;

    var tag = target.tagName.toLowerCase();
    var text = getElementText(target);
    var className = getElementClass(target);
    var outer = "";
    try {
      outer = String(target.outerHTML || "").replace(/\\s+/g, " ").trim().slice(0, 420);
    } catch (_) {}

    setPickerMode(false);
    try {
      window.parent.postMessage(
        {
          source: "appforge-preview-element",
          element: {
            tagName: tag,
            text: text,
            className: className,
            id: target.id || "",
            ariaLabel: target.getAttribute("aria-label") || "",
            placeholder: target.getAttribute("placeholder") || "",
            href: target.getAttribute("href") || "",
            selector: buildSelector(target),
            pathname: window.location.pathname || "/",
            outerHtmlSnippet: outer,
          },
        },
        "*"
      );
    } catch (_) {}
  }

  function onKeyDown(event) {
    if (!pickerActive) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setPickerMode(false);
      try {
        window.parent.postMessage({ source: "appforge-preview-picker-cancelled" }, "*");
      } catch (_) {}
    }
  }

  function setPickerMode(active) {
    pickerActive = Boolean(active);
    if (pickerActive) {
      ensureOverlay();
      document.documentElement.style.cursor = "crosshair";
      window.addEventListener("mousemove", onMouseMove, true);
      window.addEventListener("click", onClickCapture, true);
      window.addEventListener("keydown", onKeyDown, true);
      document.addEventListener("mouseleave", onMouseLeave);
    } else {
      hideOverlay();
      document.documentElement.style.cursor = "";
      window.removeEventListener("mousemove", onMouseMove, true);
      window.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("mouseleave", onMouseLeave);
    }
  }

  window.addEventListener("message", function (event) {
    var data = event.data;
    if (!data || data.source !== "appforge-studio") return;
    if (data.type === "set-picker-mode") {
      setPickerMode(Boolean(data.active));
    } else if (data.type === "ping-bridge") {
      try {
        window.parent.postMessage({ source: "appforge-bridge-ready", version: 3 }, "*");
      } catch (_) {}
    }
  });

  try {
    window.parent.postMessage({ source: "appforge-bridge-ready", version: 3 }, "*");
  } catch (_) {}
})();
`;

export const APPFORGE_ERROR_BOUNDARY_FILE: StarterFile = {
  path: "src/app/error.tsx",
  content: `"use client";

import { useEffect } from "react";

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (typeof window !== "undefined" && window.parent !== window) {
      window.parent.postMessage(
        {
          source: "appforge-preview-error",
          kind: "react-render",
          summary: error.message || "React render error",
          details: error.stack || error.message || "Unhandled React error boundary",
          httpStatus: 0,
          fingerprint: "react:" + (error.message || "").slice(0, 80),
        },
        "*"
      );
    }
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-slate-100">
      <div className="max-w-md rounded-2xl border border-rose-500/30 bg-slate-900 p-6 shadow-xl">
        <p className="text-xs font-semibold uppercase tracking-wider text-rose-400">
          Application Runtime Error
        </p>
        <h2 className="mt-2 text-lg font-semibold text-white">
          Something went wrong while rendering
        </h2>
        <p className="mt-2 break-words font-mono text-xs text-rose-200">
          {error.message || "Unexpected client exception"}
        </p>
        <button
          type="button"
          onClick={() => reset()}
          className="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          Try Again
        </button>
      </div>
    </div>
  );
}
`,
};

export const SANDBOX_UI_KIT_FILES: StarterFile[] = [
  {
    path: "src/lib/utils.ts",
    content: `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`,
  },
  {
    path: "src/lib/auth.ts",
    content: `import crypto from "node:crypto";
import { cookies } from "next/headers";

export interface SessionUser {
  id: string;
  email: string;
  name?: string;
  role?: string;
}

const SESSION_COOKIE_NAME = "appforge_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 14; // 14 days

function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET ||
    process.env.APPFORGE_AI_PROXY_TOKEN ||
    "appforge-generated-app-session-secret"
  );
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return \`\${salt}:\${derived}\`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, "hex");
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function createSessionToken(user: SessionUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      ...user,
      exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
    }),
    "utf8"
  ).toString("base64url");

  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(payload)
    .digest("base64url");

  return \`\${payload}.\${sig}\`;
}

export function verifySessionToken(token: string): SessionUser | null {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(payload)
    .digest("base64url");

  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as SessionUser & { exp?: number };
    if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (!parsed.id || !parsed.email) return null;
    return {
      id: parsed.id,
      email: parsed.email,
      name: parsed.name,
      role: parsed.role,
    };
  } catch {
    return null;
  }
}

export function setSessionCookie(user: SessionUser): void {
  const token = createSessionToken(user);
  cookies().set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(): void {
  cookies().set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export function getSessionUser(): SessionUser | null {
  const token = cookies().get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}
`,
  },
  {
    path: "src/lib/media.ts",
    content: `export type MediaTopic =
  | "tech"
  | "saas"
  | "fitness"
  | "food"
  | "finance"
  | "wellness"
  | "travel"
  | "ecommerce"
  | "education"
  | "design"
  | "realestate"
  | "gaming"
  | "avatar";

const CURATED_PHOTOS: Record<MediaTopic, string[]> = {
  tech: [
    "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=1000&q=80",
  ],
  saas: [
    "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1000&q=80",
  ],
  fitness: [
    "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?auto=format&fit=crop&w=1000&q=80",
  ],
  food: [
    "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=1000&q=80",
  ],
  finance: [
    "https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1579621970563-ebec7560ff3e?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?auto=format&fit=crop&w=1000&q=80",
  ],
  wellness: [
    "https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1545205597-3d9d02c29597?auto=format&fit=crop&w=1000&q=80",
  ],
  travel: [
    "https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=1000&q=80",
  ],
  ecommerce: [
    "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1000&q=80",
  ],
  education: [
    "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1513258496099-48168024aec0?auto=format&fit=crop&w=1000&q=80",
  ],
  design: [
    "https://images.unsplash.com/photo-1561070791-2526d30994b5?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1558655146-9f40138edfeb?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?auto=format&fit=crop&w=1000&q=80",
  ],
  realestate: [
    "https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1000&q=80",
  ],
  gaming: [
    "https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1550745165-9bc0b252726f?auto=format&fit=crop&w=1000&q=80",
  ],
  avatar: [
    "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=240&q=80",
    "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=240&q=80",
    "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=240&q=80",
    "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=240&q=80",
  ],
};

/**
 * Returns a verified, high-resolution stock photo URL for any app category (never 404s).
 */
export function getStockPhoto(topic: string = "saas", index = 0): string {
  const key = topic.toLowerCase().replace(/[^a-z]/g, "") as MediaTopic;
  const list = CURATED_PHOTOS[key] ?? CURATED_PHOTOS.saas;
  return list[Math.abs(index) % list.length];
}

export function getAvatarUrl(seed = 0): string {
  return getStockPhoto("avatar", seed);
}
`,
  },
  {
    path: "src/components/ui/button.tsx",
    content: `"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg" | "icon";
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary:
    "bg-indigo-600 text-white shadow-sm hover:bg-indigo-500 active:scale-[0.98]",
  secondary:
    "bg-slate-100 text-slate-900 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700",
  outline:
    "border border-slate-300 bg-transparent text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800",
  ghost:
    "bg-transparent text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
  danger:
    "bg-rose-600 text-white shadow-sm hover:bg-rose-500 active:scale-[0.98]",
};

const SIZE_CLASSES: Record<NonNullable<ButtonProps["size"]>, string> = {
  sm: "h-8 rounded-lg px-3 text-xs",
  md: "h-10 rounded-xl px-4 text-sm",
  lg: "h-12 rounded-xl px-5 text-sm",
  icon: "h-10 w-10 rounded-xl p-0",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:pointer-events-none disabled:opacity-50",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...props}
    />
  )
);
Button.displayName = "Button";
`,
  },
  {
    path: "src/components/ui/card.tsx",
    content: `import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900",
        className
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-1 p-5", className)} {...props} />;
}

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        "text-base font-semibold tracking-tight text-slate-900 dark:text-white",
        className
      )}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn("text-xs text-slate-500 dark:text-slate-400", className)}
      {...props}
    />
  );
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 pb-5", className)} {...props} />;
}
`,
  },
  {
    path: "src/components/ui/badge.tsx",
    content: `import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "success" | "warning" | "danger" | "info";
}

const BADGE_VARIANTS: Record<NonNullable<BadgeProps["variant"]>, string> = {
  default:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
  success:
    "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  warning:
    "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  danger:
    "bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300",
  info: "bg-indigo-500/15 text-indigo-700 border-indigo-500/30 dark:text-indigo-300",
};

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
        BADGE_VARIANTS[variant],
        className
      )}
      {...props}
    />
  );
}
`,
  },
  {
    path: "src/components/ui/dialog.tsx",
    content: `"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  sheet?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  sheet = false,
  className,
  children,
}: DialogProps) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex bg-black/60 backdrop-blur-sm",
        sheet
          ? "items-end justify-center sm:items-center sm:p-4"
          : "items-center justify-center p-4"
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "max-h-[90vh] w-full overflow-y-auto border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100",
          sheet
            ? "max-w-md rounded-t-3xl p-5 sm:rounded-2xl"
            : "max-w-lg rounded-2xl p-6",
          className
        )}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
`,
  },
  {
    path: "src/components/ui/tabs.tsx",
    content: `"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface TabOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: TabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80",
        className
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            onClick={() => onChange(item.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all",
              active
                ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            )}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" && (
              <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300">
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
`,
  },
];

export const SANDBOX_STARTER_FILES: StarterFile[] = [
  {
    path: "package.json",
    content: JSON.stringify(
      {
        name: "appforge-generated-app",
        version: "0.1.0",
        private: true,
        scripts: {
          dev: "next dev -H 0.0.0.0 -p 3000",
          build: "next build",
          start: "next start -H 0.0.0.0 -p 3000",
          typecheck: "tsc --noEmit",
        },
        dependencies: {
          "@prisma/client": "5.22.0",
          clsx: "2.1.1",
          "date-fns": "4.1.0",
          "framer-motion": "11.15.0",
          "lucide-react": "0.468.0",
          next: "14.2.35",
          react: "18.3.1",
          "react-dom": "18.3.1",
          recharts: "2.15.0",
          "tailwind-merge": "2.6.0",
          three: "0.170.0",
          zod: "3.24.2",
        },
        devDependencies: {
          "@types/node": "20.17.19",
          "@types/react": "18.3.18",
          "@types/react-dom": "18.3.5",
          "@types/three": "0.170.0",
          autoprefixer: "10.4.20",
          postcss: "8.4.49",
          prisma: "5.22.0",
          tailwindcss: "3.4.17",
          typescript: "5.7.3",
        },
      },
      null,
      2
    ),
  },
  {
    path: ".gitignore",
    content: `node_modules/
.next/
.env
.env*.local
prisma/*.db-journal
.DS_Store
`,
  },
  {
    path: ".env",
    content: 'DATABASE_URL="file:/home/user/app/prisma/dev.db"\n',
  },
  {
    path: "next.config.mjs",
    content: `/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
`,
  },
  {
    path: "tsconfig.json",
    content: JSON.stringify(
      {
        compilerOptions: {
          lib: ["dom", "dom.iterable", "esnext"],
          allowJs: true,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "preserve",
          incremental: true,
          plugins: [{ name: "next" }],
          paths: { "@/*": ["./src/*"] },
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
        exclude: ["node_modules"],
      },
      null,
      2
    ),
  },
  {
    path: "tailwind.config.js",
    content: `/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
`,
  },
  {
    path: "postcss.config.js",
    content: `module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
`,
  },
  {
    path: "prisma/schema.prisma",
    content: `generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}

model Item {
  id        String   @id @default(cuid())
  title     String
  status    String   @default("active")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}
`,
  },
  {
    path: "src/lib/prisma.ts",
    content: `import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
`,
  },
  ...SANDBOX_UI_KIT_FILES,
  {
    path: APPFORGE_BRIDGE_SCRIPT_PATH,
    content: APPFORGE_BRIDGE_SCRIPT_CONTENT,
  },
  APPFORGE_ERROR_BOUNDARY_FILE,
  {
    path: "src/app/globals.css",
    content: `@tailwind base;
@tailwind components;
@tailwind utilities;

body {
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
`,
  },
  {
    path: "src/app/layout.tsx",
    content: `import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AppForge Live App",
  description: "Generated inside an E2B Cloud Sandbox",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {children}
        <script src="/__appforge-bridge.js" async />
      </body>
    </html>
  );
}
`,
  },
  {
    path: "src/app/page.tsx",
    content: `export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-6 py-16 text-center text-slate-100">
      <div className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
        E2B Cloud Sandbox Online
      </div>
      <h1 className="mt-4 text-3xl font-bold tracking-tight text-white">
        Your Full-Stack Sandbox Is Live
      </h1>
      <p className="mt-2 text-sm text-slate-400">
        Next.js App Router + Tailwind CSS + Recharts + Framer Motion + Prisma SQLite ready for AI generation.
      </p>
    </main>
  );
}
`,
  },
  {
    path: "src/app/api/items/route.ts",
    content: `import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const items = await prisma.item.findMany({
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  const body = await request.json();
  const item = await prisma.item.create({
    data: { title: String(body.title || "Untitled") },
  });
  return NextResponse.json({ item }, { status: 201 });
}
`,
  },
];
