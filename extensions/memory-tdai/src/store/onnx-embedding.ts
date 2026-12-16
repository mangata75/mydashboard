import { spawn } from "child_process";
import { EmbeddingNotReadyError } from "./embedding.js";

const TAG = "[memory-tdai] [onnx-embedding]";
const PYTHON_SCRIPT = "/root/.openclaw/memory-tdai/onnx_embedding.py";

/**
 * ONNX Embedding Service wrapper
 * Uses Python ONNX Runtime + transformers tokenizer
 */
export class OnnxEmbeddingService {
  private isReady = false;
  private initializing = false;
  private logger: { debug?: (m: string) => void; info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void } | undefined;

  constructor(opts: { logger?: typeof this.logger }) {
    this.logger = opts.logger;
  }

  async startWarmup(): Promise<void> {
    if (this.isReady || this.initializing) return;
    
    this.initializing = true;
    this.logger?.info(`${TAG} Starting ONNX embedding service warmup...`);
    
    // Test if Python script works
    try {
      const test = await this.callPython(["test"]);
      if (test && test.length > 0) {
        this.isReady = true;
        this.logger?.info(`${TAG} ONNX embedding service ready (dims=${test[0].length})`);
      }
    } catch (err) {
      this.logger?.error(`${TAG} Warmup failed: ${err}`);
    } finally {
      this.initializing = false;
    }
  }

  get ready(): boolean {
    return this.isReady;
  }

  async embed(text: string): Promise<Float32Array> {
    if (!this.isReady) {
      throw new EmbeddingNotReadyError("ONNX embedding service not ready");
    }
    const results = await this.embedBatch([text]);
    return results[0];
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    if (!this.isReady) {
      throw new EmbeddingNotReadyError("ONNX embedding service not ready");
    }
    return this.callPython(texts);
  }

  // Direct Python call without recursive warmup
  private async callPython(texts: string[]): Promise<Float32Array[]> {
    return new Promise((resolve, reject) => {
      const python = spawn("python3", [PYTHON_SCRIPT], {
        stdio: ["pipe", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";

      python.stdout.on("data", (data) => {
        stdout += data.toString();
      });

      python.stderr.on("data", (data) => {
        stderr += data.toString();
        // Log loading messages but don't treat as error
        if (data.toString().includes("Loading") || data.toString().includes("loaded")) {
          this.logger?.debug?.(`${TAG} ${data.toString().trim()}`);
        }
      });

      python.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(`Python script failed: ${stderr || stdout}`));
          return;
        }

        try {
          const result = JSON.parse(stdout);
          if (result.error) {
            reject(new Error(result.error));
            return;
          }

          const embeddings = result.embeddings.map((e: number[]) => new Float32Array(e));
          resolve(embeddings);
        } catch (err) {
          reject(new Error(`Failed to parse output: ${stdout}`));
        }
      });

      python.on("error", (err) => {
        reject(err);
      });

      // Send input
      python.stdin.write(JSON.stringify({ texts }));
      python.stdin.end();
    });
  }
}
