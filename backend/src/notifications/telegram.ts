import { config } from "../config.js";

export interface TelegramResult {
  ok: boolean;
  error?: string;
  retryAfterSec?: number;
}

export const telegramConfigured = () => Boolean(config.telegramBotToken && config.telegramChatId);
export const groupConfigured = () => Boolean(config.telegramBotToken && config.telegramGroupChatId);

/** silent: no sound on the phone. chatId: send to this chat instead of your own (used for the friends' group). */
export interface SendOptions {
  silent?: boolean;
  chatId?: string;
}

/** Send one HTML-formatted message, optionally with a single URL button. */
export async function sendTelegram(
  text: string,
  button?: { text: string; url: string },
  opts: SendOptions = {},
): Promise<TelegramResult> {
  const chatId = opts.chatId ?? config.telegramChatId;
  if (!config.telegramBotToken || !chatId) return { ok: false, error: "TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set" };
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  // A silent message shows up in the chat but the phone does not ring or buzz.
  if (opts.silent) body.disable_notification = true;
  if (button) body.reply_markup = { inline_keyboard: [[{ text: button.text, url: button.url }]] };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      parameters?: { retry_after?: number };
    };
    if (res.ok && json.ok) return { ok: true };
    return {
      ok: false,
      error: `Telegram ${res.status}: ${json.description ?? "unknown error"}`,
      retryAfterSec: json.parameters?.retry_after,
    };
  } catch (err) {
    return { ok: false, error: `Telegram request failed: ${(err as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}

/** Send with up to 3 attempts, honouring Telegram's retry_after on 429. */
export async function sendTelegramWithRetry(
  text: string,
  button?: { text: string; url: string },
  opts: SendOptions = {},
): Promise<TelegramResult> {
  let last: TelegramResult = { ok: false, error: "not attempted" };
  for (let i = 0; i < 3; i++) {
    last = await sendTelegram(text, button, opts);
    if (last.ok) return last;
    if (/not set|chat not found|bot was blocked|Unauthorized|400/i.test(last.error ?? "")) return last; // won't fix itself
    await new Promise((r) => setTimeout(r, (last.retryAfterSec ?? 2 ** i) * 1000));
  }
  return last;
}

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
