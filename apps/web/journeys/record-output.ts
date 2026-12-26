import type { Page } from "@playwright/test";

declare global {
  var recorded: {
    rate: number;
    state?: AudioContextState;
    readonly blocks: Array<Float32Array<ArrayBuffer>>;
  };
}

/** Keeps every sample that the page sends to the speakers. Call it before opening the page. */
export async function recordOutput(page: Page) {
  await page.addInitScript(() => {
    const processor = `registerProcessor("recorder", class extends AudioWorkletProcessor {
      process([input]) {
        const [first] = input;
        this.port.postMessage(first ? first.slice() : new Float32Array(128));
        return true;
      }
    })`;
    globalThis.recorded = { rate: 0, blocks: [] };
    const listen = async (node: AudioNode) => {
      const { context } = node;
      globalThis.recorded.rate = context.sampleRate;
      context.addEventListener("statechange", () => {
        globalThis.recorded.state = context.state;
      });
      const code = URL.createObjectURL(new Blob([processor], { type: "text/javascript" }));
      await context.audioWorklet.addModule(code);
      const recorder = new AudioWorkletNode(context, "recorder", {
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: "explicit",
      });
      recorder.port.addEventListener(
        "message",
        ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) =>
          globalThis.recorded.blocks.push(data),
      );
      recorder.port.start();
      node.connect(recorder);
    };
    // oxlint-disable-next-line typescript/unbound-method -- The proxy calls it with its node.
    AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, {
      apply(connect, node: AudioNode, target: [AudioNode]): unknown {
        if (target[0] instanceof AudioDestinationNode) void listen(node);
        return Reflect.apply(connect, node, target);
      },
    });
  });
  return async () => {
    const { rate, samples } = await page.evaluate(async () => {
      const reader = new FileReader();
      reader.readAsDataURL(new Blob(globalThis.recorded.blocks));
      await new Promise((done) => reader.addEventListener("load", done));
      const { result } = reader;
      return {
        rate: globalThis.recorded.rate,
        samples: typeof result === "string" ? (result.split(",")[1] ?? "") : "",
      };
    });
    const bytes = Buffer.from(samples, "base64");
    return {
      rate,
      samples: new Float32Array(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
      ),
    };
  };
}

export type Recording = Awaited<ReturnType<Awaited<ReturnType<typeof recordOutput>>>>;

/** Each wave of a recorded tone: when it began, how high it sounds, and its loudest sample. */
export function wavesIn({ rate, samples }: Recording) {
  const waves: Array<{ readonly at: number; readonly hertz: number; readonly peak: number }> = [];
  let start = 0;
  let peak = 0;
  samples.forEach((sample, index) => {
    const before = samples[index - 1] ?? 0;
    if (before < 0 && sample >= 0) {
      // Between two samples, where the line crosses zero.
      const crossing = index - sample / (sample - before);
      waves.push({ at: start / rate, hertz: rate / (crossing - start), peak });
      start = crossing;
      peak = 0;
    }
    peak = Math.max(peak, Math.abs(sample));
  });
  return waves;
}
