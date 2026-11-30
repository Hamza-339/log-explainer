import { buildDiscordMessage } from './discord-message';
import { NotificationPayload } from './webhook-sender.interface';

const basePayload: NotificationPayload = {
  fingerprint: 'fp-1',
  errorType: 'TypeError',
  service: 'billing-api',
  summary: 'Something went wrong',
  rootCause: 'A value was undefined',
  suggestedFix: 'Add a null check',
  severity: 'medium',
};

describe('buildDiscordMessage', () => {
  it('titles the message with errorType and service', () => {
    const message = buildDiscordMessage(basePayload);

    expect(message.content).toContain('TypeError');
    expect(message.content).toContain('billing-api');
    expect(message.embeds[0].title).toContain('TypeError');
    expect(message.embeds[0].title).toContain('billing-api');
  });

  it('includes the summary, root cause, suggested fix, and severity as embed fields', () => {
    const message = buildDiscordMessage(basePayload);
    const fields = message.embeds[0].fields;

    expect(fields.find((f) => f.name === 'Summary')?.value).toBe(basePayload.summary);
    expect(fields.find((f) => f.name === 'Root cause')?.value).toBe(basePayload.rootCause);
    expect(fields.find((f) => f.name === 'Suggested fix')?.value).toBe(basePayload.suggestedFix);
    expect(fields.find((f) => f.name === 'Severity')?.value).toContain('MEDIUM');
  });

  it('falls back to errorType alone when service is absent', () => {
    const message = buildDiscordMessage({ ...basePayload, service: undefined });

    expect(message.embeds[0].title).toContain('TypeError');
    expect(message.embeds[0].title).not.toContain('undefined');
  });

  it.each([
    ['low', 0x2ecc71],
    ['medium', 0xf1c40f],
    ['high', 0xe74c3c],
  ] as const)('colors a %s severity message %i', (severity, color) => {
    const message = buildDiscordMessage({ ...basePayload, severity });

    expect(message.embeds[0].color).toBe(color);
  });

  it('tags high severity with a distinct emoji from low severity', () => {
    const high = buildDiscordMessage({ ...basePayload, severity: 'high' });
    const low = buildDiscordMessage({ ...basePayload, severity: 'low' });

    expect(high.content).not.toBe(low.content);
    expect(high.embeds[0].title).not.toBe(low.embeds[0].title);
  });
});
