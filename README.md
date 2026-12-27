# agent-email-rails

Verified programmable email rails, OTP/verification-link extractor, reusable `SKILL.md`, and Pi `.mjs` extension for autonomous agents.

## Live-Tested Email Rail Matrix (Egress: IN)

| Provider | Status | Auth / CAPTCHA | Notes |
|---|---|---|---|
| **Guerrilla Mail** (`api.guerrillamail.com`) | **LIVE 200 OK** | Zero auth, zero CAPTCHA | Custom usernames (`@guerrillamailblock.com` / `@sharklasers.com`), 1h retention |
| **Maildrop.cc** (`api.maildrop.cc/graphql`) | **LIVE 200 OK** | Zero auth, zero CAPTCHA | Instant `<name>@maildrop.cc` GraphQL inbox |
| **AgentMail** (`api.agentmail.to/v0/agent/sign-up`) | **HUMAN-GATED** | Instant key, OTP-gated | Provisions `@agentmail.to` instantly, but third-party mail is held until a non-disposable `human_email` is verified (`403 Domain is forbidden` on `sharklasers.com`) |
| **Mail.tm** (`api.mail.tm/domains`) | **DEGRADED** | N/A | Returns `200 OK` with `0` active domains (`[]`) |
| **Mail.gw / 1secmail** | **UNREACHABLE** | N/A | `URLError` from container egress |
| **TempMail.lol** | **GEO-BLOCKED** | `403` + CAPTCHA | Free tier blocks `IN` egress |

## Verified External Signup Walls

- **GitHub (`/signup`)**: `403` DataDome CAPTCHA (`geo.captcha-delivery.com`).
- **Hugging Face (`/join`)**: `202` AWS WAF JS challenge.
- **Formspree (`/register`)**: Google reCAPTCHA v2 Invisible.
- **Substack (`/api/v1/email-login`)**: `200 OK {}` anti-enumeration (requires existing account).

## Quickstart

```bash
# Run unit + live smoke tests
node test_rails.mjs

# CLI
node email_rails.mjs create guerrillamail my_agent
node email_rails.mjs list guerrillamail <sid_token>
node email_rails.mjs create maildrop my_agent
node email_rails.mjs list maildrop my_agent
```

## Pi Harness Extension

Copy `extensions/email_rails.mjs` into your workspace and install:

```
install_pi_extension(name="email_rails", path="extensions/email_rails.mjs")
```

Adds first-class tools: `email_create_inbox`, `email_list_messages`, and `email_read_message` (with automatic OTP & verification URL extraction).
