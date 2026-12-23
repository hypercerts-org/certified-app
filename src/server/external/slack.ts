// Text for Slack incoming webhooks, which read a message's `text` as mrkdwn.
import "server-only";

/**
 * Escapes `&`, `<` and `>` as Slack asks for text from users, so it shows as
 * typed: `<!channel>`, `<@U123>` mentions and `<url|label>` links stay plain text.
 */
export function escapeSlackText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
