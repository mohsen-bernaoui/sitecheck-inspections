import { env, pipeline } from '@huggingface/transformers';

/**
 * Turns a sentence into 384 numbers whose direction carries its meaning (all-MiniLM-L6-v2, 8-bit).
 * Runs in this process on the CPU: defect notes are not sent to any outside service.
 */
let model: Promise<(text: string, options: object) => Promise<{ data: Float32Array }>> | undefined;

export async function embed(text: string): Promise<number[]> {
  env.cacheDir = process.env.MODEL_DIR ?? './models';
  model ??= pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' }) as never;
  const output = await (await model!)(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}
