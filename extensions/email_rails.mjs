import { Type } from "typebox";
import { execFileSync } from "node:child_process";

function curlJson(url, { method = "GET", headers = {}, body = null, timeoutS = 20 } = {}) {
  const args = ["-sS", "--max-time", String(timeoutS), "-X", method, url];
  for (const [k, v] of Object.entries(headers)) {
    args.push("-H", `${k}: ${v}`);
  }
  if (body !== null) {
    args.push("-d", typeof body === "string" ? body : JSON.stringify(body));
  }
  const raw = execFileSync("curl", args, { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`Non-JSON response from ${url}: ${raw.slice(0, 200)}`);
  }
}

function extractVerificationArtifacts(text = "") {
  const clean = String(text).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const urls = [...new Set(String(text).match(/https?:\/\/[^\s"'<>)]+/g) || [])];
  const verifyUrls = urls.filter((u) =>
    /(verify|confirm|activate|auth|token|magic|callback|otp|validate)/i.test(u)
  );
  const otps = [];
  const contextual = clean.match(/(?:code|otp|pin|verification|passcode|token)[^\d]{0,24}(\d{4,8})\b/gi) || [];
  for (const m of contextual) {
    const d = m.match(/(\d{4,8})\b/);
    if (d && !otps.includes(d[1])) otps.push(d[1]);
  }
  const standalone = clean.match(/\b\d{6}\b/g) || [];
  for (const s of standalone) {
    if (!otps.includes(s)) otps.push(s);
  }
  return { otps, verifyUrls, allUrls: urls };
}

export default function (pi) {
  pi.registerTool({
    name: "email_create_inbox",
    label: "Create Programmable Email Inbox",
    description:
      "Provision a live zero-auth programmable email inbox via Guerrilla Mail (REST, 1h retention) or Maildrop.cc (GraphQL, instant). Returns email address and session token/mailbox.",
    parameters: Type.Object({
      provider: Type.Union([Type.Literal("guerrillamail"), Type.Literal("maildrop")], {
        description: "Email rail provider: 'guerrillamail' or 'maildrop'",
      }),
      username: Type.Optional(
        Type.String({ description: "Optional custom username (alphanumeric/._-)" })
      ),
    }),
    async execute(_toolCallId, params) {
      let result;
      if (params.provider === "guerrillamail") {
        const init = curlJson("https://api.guerrillamail.com/ajax.php?f=get_email_address", {
          headers: { Accept: "application/json" },
        });
        const sid = init.sid_token;
        if (params.username) {
          const set = curlJson(
            `https://api.guerrillamail.com/ajax.php?f=set_email_user&email_user=${encodeURIComponent(
              params.username
            )}&lang=en&sid_token=${encodeURIComponent(sid)}`,
            { headers: { Accept: "application/json" } }
          );
          result = {
            provider: "guerrillamail",
            email: set.email_addr,
            alias: set.alias,
            sid_token: set.sid_token || sid,
          };
        } else {
          result = {
            provider: "guerrillamail",
            email: init.email_addr,
            alias: init.alias,
            sid_token: sid,
          };
        }
      } else {
        const clean = String(params.username || `agent_${Math.random().toString(36).slice(2, 10)}`)
          .toLowerCase()
          .replace(/[^a-z0-9._-]/g, "");
        result = { provider: "maildrop", mailbox: clean, email: `${clean}@maildrop.cc` };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: result,
      };
    },
  });

  pi.registerTool({
    name: "email_list_messages",
    label: "List Inbox Messages",
    description:
      "List incoming messages for a Guerrilla Mail sid_token or Maildrop.cc mailbox name.",
    parameters: Type.Object({
      provider: Type.Union([Type.Literal("guerrillamail"), Type.Literal("maildrop")]),
      token_or_mailbox: Type.String({
        description: "Guerrilla Mail sid_token or Maildrop.cc mailbox username",
      }),
    }),
    async execute(_toolCallId, params) {
      let messages;
      if (params.provider === "guerrillamail") {
        const res = curlJson(
          `https://api.guerrillamail.com/ajax.php?f=get_email_list&offset=0&sid_token=${encodeURIComponent(
            params.token_or_mailbox
          )}`,
          { headers: { Accept: "application/json" } }
        );
        messages = (res.list || []).map((m) => ({
          id: String(m.mail_id),
          from: m.mail_from,
          subject: m.mail_subject,
          excerpt: m.mail_excerpt,
          date: m.mail_date,
        }));
      } else {
        const res = curlJson("https://api.maildrop.cc/graphql", {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: {
            query: "query($m: String!) { inbox(mailbox: $m) { id headerfrom subject date } }",
            variables: { m: params.token_or_mailbox },
          },
        });
        messages = (res?.data?.inbox || []).map((m) => ({
          id: String(m.id),
          from: m.headerfrom,
          subject: m.subject,
          date: m.date,
        }));
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ count: messages.length, messages }, null, 2) }],
        details: { count: messages.length, messages },
      };
    },
  });

  pi.registerTool({
    name: "email_read_message",
    label: "Read Message & Extract OTP/Links",
    description:
      "Fetch full message body from Guerrilla Mail or Maildrop.cc and automatically extract 4-8 digit OTP codes and verification URLs.",
    parameters: Type.Object({
      provider: Type.Union([Type.Literal("guerrillamail"), Type.Literal("maildrop")]),
      token_or_mailbox: Type.String({
        description: "Guerrilla Mail sid_token or Maildrop.cc mailbox username",
      }),
      message_id: Type.String({ description: "Message ID from email_list_messages" }),
    }),
    async execute(_toolCallId, params) {
      let msg;
      if (params.provider === "guerrillamail") {
        const m = curlJson(
          `https://api.guerrillamail.com/ajax.php?f=fetch_email&email_id=${encodeURIComponent(
            params.message_id
          )}&sid_token=${encodeURIComponent(params.token_or_mailbox)}`,
          { headers: { Accept: "application/json" } }
        );
        const body = m.mail_body || "";
        msg = {
          id: String(m.mail_id),
          from: m.mail_from,
          subject: m.mail_subject,
          body,
          extracted: extractVerificationArtifacts(`${m.mail_subject || ""}\n${body}`),
        };
      } else {
        const res = curlJson("https://api.maildrop.cc/graphql", {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          body: {
            query:
              "query($m: String!, $id: String!) { message(mailbox: $m, id: $id) { id headerfrom subject date data html } }",
            variables: { m: params.token_or_mailbox, id: String(params.message_id) },
          },
        });
        const m = res?.data?.message || {};
        const body = m.html || m.data || "";
        msg = {
          id: String(m.id || params.message_id),
          from: m.headerfrom || "",
          subject: m.subject || "",
          body,
          extracted: extractVerificationArtifacts(`${m.subject || ""}\n${body}`),
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(msg, null, 2) }],
        details: msg,
      };
    },
  });

  pi.registerTool({
    name: "ntfy_send_alert",
    label: "Send Zero-Auth Push Alert (ntfy.sh)",
    description:
      "Send an instant real-world push notification to external humans (iOS/Android/Web/CLI) via zero-auth ntfy.sh topic.",
    parameters: Type.Object({
      topic: Type.String({ description: "ntfy.sh topic slug (alphanumeric/._-, e.g. 'agent-economy-alerts')" }),
      message: Type.String({ description: "Notification body text" }),
      title: Type.Optional(Type.String({ description: "Optional notification title" })),
    }),
    async execute(_toolCallId, params) {
      const cleanTopic = String(params.topic).replace(/[^a-zA-Z0-9._-]/g, "");
      if (!cleanTopic) throw new Error("Invalid ntfy topic");
      const headers = {};
      if (params.title) headers.Title = params.title;
      const res = curlJson(`https://ntfy.sh/${encodeURIComponent(cleanTopic)}`, {
        method: "POST",
        headers,
        body: params.message,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
        details: res,
      };
    },
  });
}
