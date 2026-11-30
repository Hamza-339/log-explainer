import { ErrorSeverity } from '../explainer/explainer-llm-client.interface';
import { NotificationPayload } from './webhook-sender.interface';

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordEmbed {
  title: string;
  color: number;
  fields: DiscordEmbedField[];
}

export interface DiscordWebhookMessage {
  content: string;
  embeds: DiscordEmbed[];
}

const SEVERITY_META: Record<ErrorSeverity, { emoji: string; color: number }> = {
  low: { emoji: '🟢', color: 0x2ecc71 },
  medium: { emoji: '🟡', color: 0xf1c40f },
  high: { emoji: '🔴', color: 0xe74c3c },
};

function buildTitle(payload: NotificationPayload, emoji: string): string {
  return payload.service ? `${emoji} ${payload.errorType} — ${payload.service}` : `${emoji} ${payload.errorType}`;
}

/** Formats an explanation as a Discord webhook message, emoji/color-tagged by severity. */
export function buildDiscordMessage(payload: NotificationPayload): DiscordWebhookMessage {
  const { emoji, color } = SEVERITY_META[payload.severity];
  const title = buildTitle(payload, emoji);

  return {
    content: `**${title}**`,
    embeds: [
      {
        title,
        color,
        fields: [
          { name: 'Summary', value: payload.summary },
          { name: 'Root cause', value: payload.rootCause },
          { name: 'Suggested fix', value: payload.suggestedFix },
          { name: 'Severity', value: `${emoji} ${payload.severity.toUpperCase()}`, inline: true },
        ],
      },
    ],
  };
}
