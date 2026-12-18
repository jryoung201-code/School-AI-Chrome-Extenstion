import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  unlinkSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const MODEL_ID = "HuggingFaceTB/SmolVLM-500M-Instruct";
const REVISION = "753c1752602b5e739af7a7fa6947a635051897a3";
const ASSETS = [
  { path: "added_tokens.json", size: 4739 },
  { path: "chat_template.json", size: 516 },
  { path: "config.json", size: 7339 },
  { path: "generation_config.json", size: 136 },
  { path: "merges.txt", size: 466391 },
  { path: "preprocessor_config.json", size: 486 },
  { path: "processor_config.json", size: 68 },
  { path: "special_tokens_map.json", size: 1069 },
  { path: "tokenizer.json", size: 3548256 },
  { path: "tokenizer_config.json", size: 28336 },
  { path: "vocab.json", size: 800662 },
  {
    path: "onnx/decoder_model_merged_q4.onnx",
    size: 229119140,
    sha256: "6d64c0fdce1c3515c40a08ff8e398bfbc0b2e961ae46d1b84b91e6a7b269b9d1"
  },
  {
    path: "onnx/embed_tokens_q4.onnx",
    size: 189235518,
    sha256: "19f4fad7cb17c6dad11b4520d2abcba173fc91f755d71907d31d11a9e5761606"
  },
  {
    path: "onnx/vision_encoder_q4.onnx",
    size: 66734107,
    sha256: "179812d5b1315edbe3e7164ea3d847c52723692e83ac9c770a5234962663fcad"
  }
];

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modelDirectory = path.join(projectRoot, "dist", "models", MODEL_ID);

async function fileMatches(filePath, asset) {
  if (!existsSync(filePath) || statSync(filePath).size !== asset.size) return false;
  if (!asset.sha256) return true;

  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex") === asset.sha256;
}

async function fetchAsset(asset) {
  const destination = path.join(modelDirectory, asset.path);
  if (await fileMatches(destination, asset)) return;

  mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.partial`;
  const urlPath = asset.path.split("/").map(encodeURIComponent).join("/");
  const url = `https://huggingface.co/${MODEL_ID}/resolve/${REVISION}/${urlPath}`;
  console.log(`Bundling ${asset.path} (${(asset.size / 1024 ** 2).toFixed(1)} MB)`);

  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`Model asset request failed (${response.status}): ${asset.path}`);
    }

    let received = 0;
    const hash = createHash("sha256");
    const meter = new Transform({
      transform(chunk, encoding, callback) {
        received += chunk.length;
        hash.update(chunk);
        callback(null, chunk);
      }
    });

    await pipeline(
      Readable.fromWeb(response.body),
      meter,
      createWriteStream(temporary)
    );

    if (received !== asset.size) {
      throw new Error(`Unexpected size for ${asset.path}: ${received} bytes`);
    }
    const actualHash = hash.digest("hex");
    if (asset.sha256 && actualHash !== asset.sha256) {
      throw new Error(
        `Checksum mismatch for ${asset.path}: expected ${asset.sha256}, got ${actualHash}`
      );
    }

    if (existsSync(destination)) unlinkSync(destination);
    renameSync(temporary, destination);
  } catch (error) {
    if (existsSync(temporary)) unlinkSync(temporary);
    throw error;
  }
}

for (const asset of ASSETS) await fetchAsset(asset);

const totalBytes = ASSETS.reduce((total, asset) => total + asset.size, 0);
console.log(
  `Offline model bundle ready: ${MODEL_ID} (${(totalBytes / 1024 ** 2).toFixed(1)} MiB).`
);
