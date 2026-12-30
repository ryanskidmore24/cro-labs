import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { SourceError } from '@/lib/ads/types';
import { CLAUDE_MODEL } from './models';

/**
 * Asks Claude one question and returns the answer in the shape asked for. It
 * never gets tools, so whatever a page or an ad says, it cannot change anything.
 */
export async function askClaude<T extends z.ZodType>(system: string, content: string, shape: T, maxTokens = 16_000): Promise<z.infer<T>> {
  if (!process.env.ANTHROPIC_API_KEY) throw new SourceError('AI is not set up on this server yet.');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  let reply;
  try {
    reply = await client.beta.messages.parse({
      model: CLAUDE_MODEL,
      max_tokens: maxTokens,
      system,
      // If the model declines, the API tries another one within the same request
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(shape) },
      messages: [{ role: 'user', content }],
    });
  } catch (err) {
    console.error('AI request failed:', err instanceof Error ? err.name : 'unknown');
    throw new SourceError('The AI did not answer. Please try again in a few minutes.');
  }
  if (reply.stop_reason !== 'end_turn' || !reply.parsed_output) {
    console.error(`AI answer stopped: ${reply.stop_reason}`);
    throw new SourceError('The AI gave no usable answer. Please try again.');
  }
  return reply.parsed_output as z.infer<T>;
}
