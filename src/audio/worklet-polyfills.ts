// AudioWorkletGlobalScope intentionally exposes fewer Web APIs than WorkerGlobalScope.
// wasm-bindgen's string bridge expects these two constructors during module evaluation.
const scope = globalThis as typeof globalThis & {
  TextEncoder?: typeof TextEncoder;
  TextDecoder?: typeof TextDecoder;
};

if (typeof scope.TextEncoder === "undefined") {
  class WorkletTextEncoder {
    readonly encoding = "utf-8";
    encode(value = ""): Uint8Array {
      const bytes: number[] = [];
      for (const character of value) {
        const point = character.codePointAt(0)!;
        if (point < 0x80) bytes.push(point);
        else if (point < 0x800) bytes.push(0xc0 | point >> 6, 0x80 | point & 0x3f);
        else if (point < 0x10000) bytes.push(0xe0 | point >> 12, 0x80 | point >> 6 & 0x3f, 0x80 | point & 0x3f);
        else bytes.push(0xf0 | point >> 18, 0x80 | point >> 12 & 0x3f, 0x80 | point >> 6 & 0x3f, 0x80 | point & 0x3f);
      }
      return new Uint8Array(bytes);
    }
    encodeInto(value: string, destination: Uint8Array): TextEncoderEncodeIntoResult {
      const encoded = this.encode(value); const written = Math.min(encoded.length, destination.length);
      destination.set(encoded.subarray(0, written));
      return { read: written === encoded.length ? value.length : 0, written };
    }
  }
  scope.TextEncoder = WorkletTextEncoder as unknown as typeof TextEncoder;
}

if (typeof scope.TextDecoder === "undefined") {
  class WorkletTextDecoder {
    readonly encoding = "utf-8"; readonly fatal: boolean; readonly ignoreBOM: boolean;
    constructor(_label = "utf-8", options: TextDecoderOptions = {}) { this.fatal = options.fatal ?? false; this.ignoreBOM = options.ignoreBOM ?? false; }
    decode(input?: AllowSharedBufferSource): string {
      if (!input) return "";
      const bytes = input instanceof ArrayBuffer || input instanceof SharedArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      let result = "";
      for (let index = 0; index < bytes.length;) {
        const first = bytes[index++];
        if (first < 0x80) { result += String.fromCodePoint(first); continue; }
        const length = first < 0xe0 ? 2 : first < 0xf0 ? 3 : 4;
        let point = first & (0x7f >> length);
        for (let offset = 1; offset < length; offset++) point = point << 6 | bytes[index++] & 0x3f;
        result += String.fromCodePoint(point);
      }
      return result;
    }
  }
  scope.TextDecoder = WorkletTextDecoder as unknown as typeof TextDecoder;
}

