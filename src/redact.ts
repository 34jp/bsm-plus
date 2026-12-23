import { isIPv6 } from "node:net";

export interface Known {
  username?: string;   // os.userInfo().username
  hostname?: string;   // os.hostname()
  secrets?: string[];  // exact values, e.g. the GitHub token from settings
}

// well-known public DNS servers say nothing about the user, so they stay readable
const PUBLIC_DNS = new Set([
  "8.8.8.8", "8.8.4.4",                  // Google
  "1.1.1.1", "1.0.0.1",                  // Cloudflare
  "9.9.9.9", "149.112.112.112",          // Quad9
  "2001:4860:4860::8888", "2001:4860:4860::8844",
  "2606:4700:4700::1111", "2606:4700:4700::1001",
  "2620:fe::fe", "2620:fe::9",
]);

// private = only reachable inside the home or company network
function ipTag(ip: string): string {
  if (PUBLIC_DNS.has(ip.toLowerCase())) return ip;
  if (/^127\.|^::1$/.test(ip)) return "%LOCALHOST_IP%";
  const isPrivate =
    /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) ||
    /^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/i.test(ip);
  return isPrivate ? "%PRIVATE_IP%" : "%IP%";
}

// handles labels in front ("IP:2a02::1") and a colon behind ("fe80::1: timeout")
function redactV6(found: string): string {
  const tail = /(?<!:):$/.test(found) ? ":" : "";
  const body = found.slice(0, found.length - tail.length);
  for (let i = 0; i < body.length; i++) {
    if (i > 0 && body[i - 1] !== ":") continue;
    const ip = body.slice(i);
    if (isIPv6(ip)) return body.slice(0, i) + ipTag(ip) + tail;
  }
  return found;
}

type Rule = [label: string, pattern: RegExp, replacement: string | ((...m: any[]) => string)];

const RULES: Rule[] = [
  ["Private Key", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, "%PRIVATE_KEY%"],
  ["Discord Webhook", /https?:\/\/(?:[\w-]+\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+/gi, "%DISCORD_WEBHOOK%"],
  ["GitHub Token", /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, "%GH_TOKEN%"],
  // also covers Equicord/Vencord logs: they carry normal Discord tokens
  ["Discord Token", /\bmfa\.[\w-]{20,}|\b[MNO][\w-]{22,27}\.[\w-]{6,7}\.[\w-]{25,}|dQw4w9WgXcQ:[A-Za-z0-9+\/=]+/g, "%DISCORD_TOKEN%"],
  ["Oculus Token", /\b(?:FRL|OC)[\w-]{10,}/g, "%OCULUS_TOKEN%"],
  ["JWT", /\bey[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, "%JWT%"],
  ["Authorization", /\b(authorization\\*["']?\s*[:=]\s*)(?!\s*%).+/gi, (_m, p) => `${p}%SECRET%`],
  ["Authorization", /\b(bearer\s+)(?!\s*%)[^\s"',;\\]+/gi, (_m, p) => `${p}%SECRET%`],
  ["Cookie", /\b((?:set-)?cookie["']?\s*[:=]\s*)(?!\s*%).+/gi, (_m, p) => `${p}%COOKIE%`],
  // "key": "value", also escaped inside other JSON, or key=value up to the next space
  ["Secret", /((?:password|passwd|pwd|secret|token|api[_-]?key|steamguard|sessionid)\\*["']?\s*[:=]\s*)(\\*["'])(?!\s*%)[^\r\n]*?\2/gi, (_m, p, q) => `${p}${q}%SECRET%${q}`],
  ["Secret", /((?:password|passwd|pwd|secret|token|api[_-]?key|steamguard|sessionid)\\*["']?\s*[:=]\s*)(?!\s*%|\\*["'])\S+/gi, (_m, p) => `${p}%SECRET%`],
  ["Username", /((?:user_?name|account_?name|login)\\*["']?\s*[:=]\s*)(\\*["'])(?!\s*%)[^\r\n]*?\2/gi, (_m, p, q) => `${p}${q}%USERNAME%${q}`],
  ["Secret", /((?:^|\s)--?(?:password|token)\s+)(?!\s*%)\S+/gi, (_m, p) => `${p}%SECRET%`],
  ["Username", /((?:^|\s)--?(?:username|user)[\s=]+)(?!\s*%)\S+/gi, (_m, p) => `${p}%USERNAME%`],
  ["URL Login", /(\b[a-z][a-z0-9+.-]*:\/\/)[^\/\s:@]+:[^\/\s@]+@/gi, (_m, p) => `${p}%LOGIN%@`],
  ["Email", /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi, "%EMAIL%"],
  // C:\Users\name, C:/Users/name, C:\\Users\\name, /home/name, /Users/name
  // names with spaces are only caught if another path separator follows
  ["Username", /((?:[a-z]:|\/mnt\/[a-z]|\/[a-z])?(?:\\{1,2}|\/)(?:users|home)(?:\\{1,2}|\/))(?!%USERNAME%)(?:[^\\\/\r\n"':*?<>|]+(?=[\\\/])|[^\\\/\s"':*?<>|,;)\]]+)/gi,
    (_m, p) => `${p}%USERNAME%`],
  ["IP Address", /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.]*\d)/g,
    (m) => ipTag(m)],
  // grabs everything with two or more colons, redactV6 finds the address inside
  ["IP Address", /(?<![\w:.])\w*(?::\w*){2,}(?:%(?!PRIVATE_IP|LOCALHOST_IP|IP%)\w+)?/g,
    // "::ffff:%PRIVATE_IP%" was already handled by the IPv4 rule
    (...a: any[]) => (/^%[A-Z_]+%/.test(a.at(-1).slice(a.at(-2) + a[0].length)) ? a[0] : redactV6(a[0]))],
];

const IP_NAMES = [["%PRIVATE_IP%", "Private IP"], ["%LOCALHOST_IP%", "Localhost IP"], ["%IP%", "Public IP"]];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function redactKnown(known: Known): Rule[] {
  const rules: Rule[] = [];
  for (const s of known.secrets ?? []) {
    if (s.length >= 4) rules.push(["Secret", new RegExp(escape(s), "g"), "%SECRET%"]);
  }
  for (const [label, value, tag] of [
    ["Username", known.username, "%USERNAME%"],
    ["Hostname", known.hostname, "%HOSTNAME%"],
  ] as const) {
    if (value && value.length >= 3) {
      rules.push([label, new RegExp(`(?<![\\w%])${escape(value)}(?![\\w%])`, "gi"), tag]);
    }
  }
  return rules;
}

export function redact(text: string, known: Known = {}): string {
  // private keys span several lines, so they are removed first
  const [keyRule, ...lineRules] = RULES;
  const noKeys = text.replace(keyRule[1], "%PRIVATE_KEY% // Private Key was Filtered out Automatically.");
  const rules = [...lineRules, ...redactKnown(known)];

  return noKeys
    .split(/\r?\n/)
    .map((line) => {
      const hits = new Set<string>();
      for (const [label, pattern, replacement] of rules) {
        const next = line.replace(pattern, replacement as string);
        if (label === "IP Address") {
          for (const [tag, name] of IP_NAMES) {
            if (next.split(tag).length > line.split(tag).length) hits.add(name);
          }
        } else if (next !== line) hits.add(label);
        line = next;
      }
      if (hits.size === 0) return line;
      return `${line} // ${[...hits].join(", ")} Filtered out Automatically.`;
    })
    .join("\n");
}
