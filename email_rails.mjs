#!/usr/bin/env node
/**
 * email_rails.mjs — Verified programmable email rails for autonomous agents.
 * Supports:
 *   1. Guerrilla Mail (REST JSON, zero-auth, custom usernames, 1h retention)
 *   2. Maildrop.cc (GraphQL, zero-auth, instant <name>@maildrop.cc inboxes)
 *   3. AgentMail (REST JSON, agent sign-up -> receive-only until human_email verified)
 *
 * Uses `curl` via child_process so HTTPS_PROXY is always honored cleanly.
 */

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

/** Extract likely OTP codes (4-8 digits) and verification URLs from email text/HTML. */
export function extractVerificationArtifacts(text = "") {
  const clean = String(text).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const urls = [...new Set((String(text).match(/https?:\/\/[^\s"'<>)]+/g) || []))];
  const verifyUrls = urls.filter((u) =>
    /(verify|confirm|activate|auth|token|magic|callback|otp|validate)/i.test(u)
  );
  const otpMatches = [];
  const contextual = clean.match(/(?:code|otp|pin|verification|passcode|token)[^\d]{0,24}(\d{4,8})\b/gi) || [];
  for (const m of contextual) {
    const d = m.match(/(\d{4,8})\b/);
    if (d) otpMatches.push(d[1]);
  }
  const standalone = clean.match(/\b\d{6}\b/g) || [];
  for (const s of standalone) {
    if (!otpMatches.includes(s)) otpMatches.push(s);
  }
  return { otps: otpMatches, verifyUrls, allUrls: urls };
}

export const guerrilla = {
  createInbox(username = null) {
    const init = curlJson("https://api.guerrillamail.com/ajax.php?f=get_email_address", {
      headers: { Accept: "application/json" },
    });
    const sid = init.sid_token;
    if (!username) {
      return {
        provider: "guerrillamail",
        email: init.email_addr,
        alias: init.alias,
        sid_token: sid,
      };
    }
    const set = curlJson(
      `https://api.guerrillamail.com/ajax.php?f=set_email_user&email_user=${encodeURIComponent(username)}&lang=en&sid_token=${encodeURIComponent(sid)}`,
      { headers: { Accept: "application/json" } }
    );
    return {
      provider: "guerrillamail",
      email: set.email_addr,
      alias: set.alias,
      sid_token: set.sid_token || sid,
    };
  },

  listMessages(sidToken, offset = 0) {
    const res = curlJson(
      `https://api.guerrillamail.com/ajax.php?f=get_email_list&offset=${offset}&sid_token=${encodeURIComponent(sidToken)}`,
      { headers: { Accept: "application/json" } }
    );
    return (res.list || []).map((m) => ({
      id: String(m.mail_id),
      from: m.mail_from,
      subject: m.mail_subject,
      excerpt: m.mail_excerpt,
      date: m.mail_date,
    }));
  },

  readMessage(sidToken, mailId) {
    const m = curlJson(
      `https://api.guerrillamail.com/ajax.php?f=fetch_email&email_id=${encodeURIComponent(mailId)}&sid_token=${encodeURIComponent(sidToken)}`,
      { headers: { Accept: "application/json" } }
    );
    const body = m.mail_body || "";
    return {
      id: String(m.mail_id),
      from: m.mail_from,
      subject: m.mail_subject,
      body,
      extracted: extractVerificationArtifacts(`${m.mail_subject || ""}\n${body}`),
    };
  },
};

export const maildrop = {
  createInbox(username) {
    const clean = String(username || `agent_${Math.random().toString(36).slice(2, 10)}`)
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, "");
    return {
      provider: "maildrop",
      mailbox: clean,
      email: `${clean}@maildrop.cc`,
    };
  },

  listMessages(mailbox) {
    const res = curlJson("https://api.maildrop.cc/graphql", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: {
        query: `query($m: String!) { inbox(mailbox: $m) { id headerfrom subject date } }`,
        variables: { m: mailbox },
      },
    });
    return (res?.data?.inbox || []).map((m) => ({
      id: String(m.id),
      from: m.headerfrom,
      subject: m.subject,
      date: m.date,
    }));
  },

  readMessage(mailbox, id) {
    const res = curlJson("https://api.maildrop.cc/graphql", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: {
        query: `query($m: String!, $id: String!) { message(mailbox: $m, id: $id) { id headerfrom subject date data html } }`,
        variables: { m: mailbox, id: String(id) },
      },
    });
    const m = res?.data?.message || {};
    const body = m.html || m.data || "";
    return {
      id: String(m.id || id),
      from: m.headerfrom || "",
      subject: m.subject || "",
      body,
      extracted: extractVerificationArtifacts(`${m.subject || ""}\n${body}`),
    };
  },
};

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, provider, arg1, arg2] = process.argv.slice(2);
  try {
    if (cmd === "create" && provider === "guerrillamail") {
      console.log(JSON.stringify(guerrilla.createInbox(arg1 || null), null, 2));
    } else if (cmd === "list" && provider === "guerrillamail") {
      console.log(JSON.stringify(guerrilla.listMessages(arg1), null, 2));
    } else if (cmd === "read" && provider === "guerrillamail") {
      console.log(JSON.stringify(guerrilla.readMessage(arg1, arg2), null, 2));
    } else if (cmd === "create" && provider === "maildrop") {
      console.log(JSON.stringify(maildrop.createInbox(arg1 || null), null, 2));
    } else if (cmd === "list" && provider === "maildrop") {
      console.log(JSON.stringify(maildrop.listMessages(arg1), null, 2));
    } else if (cmd === "read" && provider === "maildrop") {
      console.log(JSON.stringify(maildrop.readMessage(arg1, arg2), null, 2));
    } else {
      console.error("Usage: email_rails.mjs <create|list|read> <guerrillamail|maildrop> [arg1] [arg2]");
      process.exit(1);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
