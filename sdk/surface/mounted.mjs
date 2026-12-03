import { closeSync, fsyncSync, openSync, readSync, writeSync } from "node:fs";

// The binary runs inside the caller's own container, which is the identity.
// Every model call it makes is one call file on that identity's 3tchedFS
// mount, admitted and receipted by the bridge. No socket, no host route.
const MOUNT = "/run/mounts/3tchedFS";
const RECEIPT_BYTES = 8 * 1024 * 1024;

export function callMounted(plugin, method, args) {
  for (const part of [plugin, method]) {
    if (!/^[A-Za-z0-9._-]+$/.test(part)) throw new Error(`unencoded operation name: ${part}`);
  }
  const fd = openSync(`${MOUNT}/plugins/${plugin}/operations/${method}/call`, "r+");
  let body;
  let synced;
  try {
    writeSync(fd, Buffer.from(JSON.stringify(args)));
    try {
      fsyncSync(fd);
    } catch (error) {
      synced = error;
    }
    body = readAll(fd);
  } finally {
    closeSync(fd);
  }
  let receipt;
  try {
    receipt = JSON.parse(body);
  } catch {
    throw new Error(`${plugin}.${method}: missing or malformed terminal receipt`);
  }
  if (receipt.error !== undefined) {
    throw new Error(`${plugin}.${method} refused: ${JSON.stringify(receipt.error)}`);
  }
  if (synced) throw new Error(`${plugin}.${method}: fsync failed without a terminal diagnostic`);
  if (receipt.plugin_id !== plugin || receipt.method !== method || !receipt.result || !("result" in receipt.result)) {
    throw new Error(`${plugin}.${method}: receipt attribution or result is absent`);
  }
  return receipt.result.result;
}

function readAll(fd) {
  const chunks = [];
  let total = 0;
  for (;;) {
    const chunk = Buffer.alloc(64 * 1024);
    const read = readSync(fd, chunk, 0, chunk.length, total);
    if (read === 0) break;
    total += read;
    if (total > RECEIPT_BYTES) throw new Error("operation receipt exceeds its bound");
    chunks.push(chunk.subarray(0, read));
  }
  return Buffer.concat(chunks).toString("utf8");
}

// The bridge hands this running command its token; complete_text serves only
// a running ai_sdk command of the same identity.
const PARENT = process.env.OPDBUS_SDK_PARENT ?? "";
const DEFAULT_OUTPUT_TOKENS = 4096;

// complete_text takes text turns. The identity's own native route (its
// selection, set by the UI picker through chat_router.SetSelection) chooses
// provider and model.
function textMessages(prompt) {
  const messages = [];
  for (const message of prompt) {
    if (!["system", "user", "assistant"].includes(message.role)) continue;
    const content = message.role === "system"
      ? message.content
      : message.content.filter((part) => part.type === "text").map((part) => part.text).join("");
    if (content.trim()) messages.push({ role: message.role, content });
  }
  if (messages.length === 0) throw new Error("prompt has no text for the model");
  return messages;
}

function finishReason(status) {
  return { unified: status === "truncated" ? "length" : "stop", raw: status };
}

function usage(raw) {
  return {
    inputTokens: { total: raw?.input_tokens, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: raw?.output_tokens, text: undefined, reasoning: undefined },
    raw,
  };
}

function outputTokens(requested) {
  return Number.isInteger(requested) && requested >= 1 ? Math.min(requested, 32768) : DEFAULT_OUTPUT_TOKENS;
}

function languageModel(modelId) {
  const model = {
    specificationVersion: "v4",
    provider: "opdbus.ai_sdk",
    modelId,
    supportedUrls: {},
    async doGenerate(options) {
      if (!PARENT) throw new Error("no running ai_sdk command: OPDBUS_SDK_PARENT is unset");
      const out = callMounted("ai_sdk", "complete_text", {
        parent: PARENT,
        messages: textMessages(options.prompt),
        max_output_tokens: outputTokens(options.maxOutputTokens),
      });
      return {
        content: [{ type: "text", text: out.content }],
        finishReason: finishReason(out.status),
        usage: usage(out.usage),
        warnings: [],
        response: { modelId: out.model || modelId },
      };
    },
    async doStream(options) {
      const result = await model.doGenerate(options);
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
            controller.enqueue({ type: "response-metadata", modelId: result.response.modelId });
            controller.enqueue({ type: "text-start", id: "0" });
            controller.enqueue({ type: "text-delta", id: "0", delta: result.content[0].text });
            controller.enqueue({ type: "text-end", id: "0" });
            controller.enqueue({ type: "finish", usage: result.usage, finishReason: result.finishReason });
            controller.close();
          },
        }),
      };
    },
  };
  return model;
}

function unsupported(kind) {
  return (modelId) => {
    throw new Error(`the identity's mount offers no ${kind} model (${modelId})`);
  };
}

// The AI SDK's global provider: a model given as a string resolves here.
export const mountedProvider = {
  specificationVersion: "v4",
  languageModel,
  embeddingModel: unsupported("embedding"),
  textEmbeddingModel: unsupported("embedding"),
  imageModel: unsupported("image"),
  transcriptionModel: unsupported("transcription"),
  speechModel: unsupported("speech"),
};
