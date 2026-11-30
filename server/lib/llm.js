/**
 * The one LLM call extraction uses. Shared by scripts/extract.js (command
 * line) and the admin upload job (website), so both extract the same way.
 * Returns the model's raw text, which runExtraction() parses and checks.
 */
import OpenAI from "openai";
import { config } from "./config.js";

let client;

export async function callExtractionLlm(prompt) {
  client ??= new OpenAI({ apiKey: config.llmApiKey, baseURL: config.llmBaseUrl });
  const res = await client.chat.completions.create({
    model: config.llmModel,
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    temperature: 0,
  });
  return res.choices[0].message.content;
}
